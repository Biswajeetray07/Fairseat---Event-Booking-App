import nodemailer from "nodemailer";
import { mailFrom, mailTransportOptions } from "../../config/mail/config.js";
import { passwordResetEmail } from "../../templates/email/password-reset.template.js";
import {
  ticketOfferEmail,
  type TicketOfferEmail,
} from "../../templates/email/ticket-offer.template.js";
import { verificationEmail } from "../../templates/email/verification.template.js";

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

/** Sends the app's emails. Every method throws if the mail server refuses the message. */
export class EmailService {
  private readonly transporter = nodemailer.createTransport(mailTransportOptions);

  async sendVerificationOTP(to: string, name: string, otp: string): Promise<void> {
    await this.send(to, verificationEmail(name, otp));
  }

  async sendPasswordResetOTP(to: string, name: string, otp: string): Promise<void> {
    await this.send(to, passwordResetEmail(name, otp));
  }

  async sendTicketOffer(to: string, offer: TicketOfferEmail): Promise<void> {
    await this.send(to, ticketOfferEmail(offer));
  }

  private async send(to: string, content: EmailContent): Promise<void> {
    await this.transporter.sendMail({ from: mailFrom, to, ...content });
  }
}

export const emailService = new EmailService();
