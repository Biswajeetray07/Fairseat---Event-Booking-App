import { codeEmailBody } from "./code.template.js";

export function passwordResetEmail(name: string, otp: string) {
  return {
    subject: "Your FairSeat password reset code",
    ...codeEmailBody({
      name,
      otp,
      intro: "Enter this code to choose a new FairSeat password:",
      ignoreNote:
        "If you did not ask to reset your password, you can ignore this email. Your password has not changed.",
    }),
  };
}
