// Outgoing email (password reset). Configure with either
//   SMTP_SERVICE (a nodemailer well-known name such as "Yahoo" or "Gmail")
// or
//   SMTP_HOST + SMTP_PORT
// plus SMTP_USER, SMTP_PASS and optionally MAIL_FROM.
const nodemailer = require("nodemailer");

function createTransport() {
    const auth = process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined;
    if (process.env.SMTP_SERVICE) {
        return nodemailer.createTransport({ service: process.env.SMTP_SERVICE, auth });
    }
    if (process.env.SMTP_HOST) {
        const port = Number(process.env.SMTP_PORT) || 587;
        return nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth });
    }
    return null;
}

function mailEnabled() {
    return Boolean(process.env.SMTP_SERVICE || process.env.SMTP_HOST);
}

// Returns true when the message was handed to an SMTP server. Without SMTP
// settings, local development prints the message instead so reset links can
// still be tested.
async function sendMail({ to, subject, text }) {
    const transport = createTransport();
    if (!transport) {
        if (process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test") {
            console.log(`\n[mail] SMTP is not configured. Message for ${to}:\nSubject: ${subject}\n\n${text}\n`);
        }
        return false;
    }
    await transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text });
    return true;
}

module.exports = { sendMail, mailEnabled };
