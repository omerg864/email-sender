import { createTransport } from 'nodemailer';

// Nodemailer waits minutes by default, which would use up the whole request
// before the fallback gets a chance to run.
const TIMEOUTS = {
	connectionTimeout: 4000,
	greetingTimeout: 4000,
	socketTimeout: 8000,
};

const readProvider = (env, name, prefix) => ({
	name,
	address: env[`${prefix}ADDRESS`] || env.EMAIL_ADDRESS,
	transport: {
		host: env[`${prefix}HOST`],
		port: env[`${prefix}PORT`],
		secure: env[`${prefix}SECURE`] === 'true',
		auth: {
			user: env[`${prefix}USERNAME`],
			pass: env[`${prefix}PASSWORD`],
		},
	},
});

/** Providers in the order they should be tried. */
export const getProviders = (env = process.env) => {
	const providers = [readProvider(env, 'primary', 'EMAIL_')];
	if (
		env.FALLBACK_EMAIL_HOST &&
		env.FALLBACK_EMAIL_USERNAME &&
		env.FALLBACK_EMAIL_PASSWORD
	) {
		providers.push(readProvider(env, 'fallback', 'FALLBACK_EMAIL_'));
	}
	return providers;
};

/** Tries each provider in turn and stops at the first one that accepts. */
export const sendWithFallback = async (providers, mail) => {
	const { fromName, ...message } = mail;
	for (const { name, address, transport } of providers) {
		try {
			await createTransport({ ...TIMEOUTS, ...transport }).sendMail({
				...message,
				from: `"${fromName}" <${address}>`,
			});
			console.log(`Email accepted by ${name} (${transport.host})`);
			return { success: true, provider: name };
		} catch (err) {
			console.error(
				`Email failed on ${name} (${transport.host}): ${err.code ?? ''} ${err.message}`,
			);
		}
	}
	return { success: false, provider: null };
};
