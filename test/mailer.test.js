import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { sendWithFallback, getProviders } from '../services/mailer.js';

// Minimal SMTP server. `rejectAt` makes it refuse that command.
const startSmtp = async (t, { rejectAt, silent } = {}) => {
	const messages = [];
	const sockets = new Set();
	const server = net.createServer((socket) => {
		sockets.add(socket);
		socket.on('error', () => {});
		if (silent) return;
		let inData = false;
		let body = '';
		let buffer = '';
		socket.write('220 fake\r\n');
		socket.on('data', (chunk) => {
			buffer += chunk;
			let end;
			while ((end = buffer.indexOf('\r\n')) !== -1) {
				const line = buffer.slice(0, end);
				buffer = buffer.slice(end + 2);
				if (inData) {
					if (line === '.') {
						inData = false;
						messages.push(body);
						socket.write('250 queued\r\n');
					} else {
						body += `${line}\n`;
					}
					continue;
				}
				const command = line.split(' ')[0].toUpperCase();
				if (command === rejectAt) {
					socket.write('550 rejected\r\n');
				} else if (command === 'EHLO') {
					socket.write('250-fake\r\n250 AUTH PLAIN\r\n');
				} else if (command === 'AUTH') {
					socket.write('235 ok\r\n');
				} else if (command === 'DATA') {
					inData = true;
					socket.write('354 go\r\n');
				} else {
					socket.write('250 ok\r\n');
				}
			}
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		sockets.forEach((socket) => socket.destroy());
		server.close();
	});
	return { port: server.address().port, messages };
};

const provider = (name, port, address = `${name}@example.test`) => ({
	name,
	address,
	transport: {
		host: '127.0.0.1',
		port,
		secure: false,
		auth: { user: 'user', pass: 'pass' },
	},
});

const mail = {
	fromName: 'JobFinder',
	to: 'someone@example.test',
	subject: 'Hello',
	text: 'Hi',
	html: '<p>Hi</p>',
};

test('uses only the primary when it works', async (t) => {
	const primary = await startSmtp(t);
	const fallback = await startSmtp(t);
	const result = await sendWithFallback(
		[provider('primary', primary.port), provider('fallback', fallback.port)],
		mail,
	);
	assert.deepEqual(result, { success: true, provider: 'primary' });
	assert.equal(primary.messages.length, 1);
	assert.equal(fallback.messages.length, 0);
});

for (const rejectAt of ['AUTH', 'MAIL', 'DATA']) {
	test(`uses the fallback when the primary rejects ${rejectAt}`, async (t) => {
		const primary = await startSmtp(t, { rejectAt });
		const fallback = await startSmtp(t);
		const result = await sendWithFallback(
			[
				provider('primary', primary.port),
				provider('fallback', fallback.port, 'alerts@fallback.test'),
			],
			mail,
		);
		assert.deepEqual(result, { success: true, provider: 'fallback' });
		assert.equal(primary.messages.length, 0);
		assert.equal(fallback.messages.length, 1);
		assert.match(
			fallback.messages[0],
			/From: "?JobFinder"? <alerts@fallback\.test>/,
		);
	});
}

test('does not wait long for a primary that never answers', async (t) => {
	const primary = await startSmtp(t, { silent: true });
	const fallback = await startSmtp(t);
	const startedAt = Date.now();
	const result = await sendWithFallback(
		[provider('primary', primary.port), provider('fallback', fallback.port)],
		mail,
	);
	assert.equal(result.provider, 'fallback');
	assert.ok(Date.now() - startedAt < 6000);
});

test('reports failure when every provider fails', async (t) => {
	const primary = await startSmtp(t, { rejectAt: 'AUTH' });
	const fallback = await startSmtp(t, { rejectAt: 'AUTH' });
	const result = await sendWithFallback(
		[provider('primary', primary.port), provider('fallback', fallback.port)],
		mail,
	);
	assert.deepEqual(result, { success: false, provider: null });
});

const primaryEnv = {
	EMAIL_HOST: 'smtp.primary.test',
	EMAIL_PORT: '465',
	EMAIL_SECURE: 'true',
	EMAIL_USERNAME: 'user',
	EMAIL_PASSWORD: 'pass',
	EMAIL_ADDRESS: 'alerts@example.test',
};

test('has no fallback until its settings are complete', () => {
	assert.equal(getProviders(primaryEnv).length, 1);
	assert.equal(
		getProviders({ ...primaryEnv, FALLBACK_EMAIL_HOST: 'x' }).length,
		1,
	);
});

test('fallback reuses the sender address unless it has its own', () => {
	const env = {
		...primaryEnv,
		FALLBACK_EMAIL_HOST: 'smtp.fallback.test',
		FALLBACK_EMAIL_PORT: '587',
		FALLBACK_EMAIL_SECURE: 'false',
		FALLBACK_EMAIL_USERNAME: 'user2',
		FALLBACK_EMAIL_PASSWORD: 'pass2',
	};
	const [primary, fallback] = getProviders(env);
	assert.equal(primary.transport.secure, true);
	assert.equal(fallback.transport.host, 'smtp.fallback.test');
	assert.equal(fallback.transport.secure, false);
	assert.equal(fallback.address, 'alerts@example.test');
	assert.equal(
		getProviders({ ...env, FALLBACK_EMAIL_ADDRESS: 'b@b.test' })[1].address,
		'b@b.test',
	);
});
