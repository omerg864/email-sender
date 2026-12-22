import asyncHandler from 'express-async-handler';
import { getProviders, sendWithFallback } from '../services/mailer.js';

const sendEmail = asyncHandler(async (req, res) => {
	const { receiver, subject, text, html, appName } = req.body;
	const result = await sendWithFallback(getProviders(), {
		fromName: appName ?? 'Omer Development',
		to: receiver,
		subject,
		text,
		html,
	});
	res.json(result);
});

export { sendEmail };
