import asyncHandler from 'express-async-handler';
import { createTransport } from 'nodemailer';

const sendEmail = asyncHandler(async (req, res) => {
	const { receiver, subject, text, html, appName } = req.body;
	var transporter = createTransport({
		host: process.env.EMAIL_HOST,
		port: process.env.EMAIL_PORT,
		secure: process.env.EMAIL_SECURE === 'true',
		auth: {
			user: process.env.EMAIL_USERNAME,
			pass: process.env.EMAIL_PASSWORD,
		},
	});

	var mailOptions = {
		from: `"${appName ?? 'Omer Development'}" <${process.env.EMAIL_ADDRESS}>`,
		to: receiver,
		subject: subject,
		text: text,
		html: html,
	};
	let success = false;
	await transporter
		.sendMail(mailOptions)
		.then(() => {
			success = true;
		})
		.catch((err) => {
			console.log(err);
			success = false;
		});
	res.json({ success });
});

export { sendEmail };
