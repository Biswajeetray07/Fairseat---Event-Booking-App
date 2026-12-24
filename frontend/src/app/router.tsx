import { createBrowserRouter } from "react-router";
import { AppLayout } from "../components/layout/AppLayout";
import { ConfirmEmailPage } from "../features/auth/ConfirmEmailPage";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage";
import { GuestOnly } from "../features/auth/GuestOnly";
import { ResetPasswordPage } from "../features/auth/ResetPasswordPage";
import { SignInPage } from "../features/auth/SignInPage";
import { SignUpPage } from "../features/auth/SignUpPage";
import { EventsPage } from "../features/events/EventsPage";
import { HomePage } from "../features/home/HomePage";
import { PrivacyPage } from "../features/legal/PrivacyPage";
import { TermsPage } from "../features/legal/TermsPage";
import { ErrorPage } from "./ErrorPage";
import { NotFoundPage } from "./NotFoundPage";

/** Every page of the app. All of them share the header and footer of AppLayout. */
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "events", element: <EventsPage /> },
      { path: "privacy", element: <PrivacyPage /> },
      { path: "terms", element: <TermsPage /> },
      {
        // Someone who is already signed in is sent on from these pages
        element: <GuestOnly />,
        children: [
          { path: "sign-in", element: <SignInPage /> },
          { path: "sign-up", element: <SignUpPage /> },
          { path: "sign-up/verify", element: <ConfirmEmailPage /> },
          { path: "forgot-password", element: <ForgotPasswordPage /> },
          { path: "reset-password", element: <ResetPasswordPage /> },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
