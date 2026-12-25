import { createBrowserRouter } from "react-router";
import { AppLayout } from "../components/layout/AppLayout";
import { AccountPage } from "../features/account/AccountPage";
import { ConfirmEmailPage } from "../features/auth/ConfirmEmailPage";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage";
import { GuestOnly } from "../features/auth/GuestOnly";
import { RequireAuth } from "../features/auth/RequireAuth";
import { ResetPasswordPage } from "../features/auth/ResetPasswordPage";
import { SignInPage } from "../features/auth/SignInPage";
import { SignUpPage } from "../features/auth/SignUpPage";
import { BookingPage } from "../features/bookings/BookingPage";
import { BookingsPage } from "../features/bookings/BookingsPage";
import { CheckInPage } from "../features/check-in/CheckInPage";
import { DemoPage } from "../features/demo/DemoPage";
import { EventPage } from "../features/events/EventPage";
import { EventsPage } from "../features/events/EventsPage";
import { HomePage } from "../features/home/HomePage";
import { ClaimTicketPage } from "../features/tickets/ClaimTicketPage";
import { TicketPage } from "../features/tickets/TicketPage";
import { TicketsPage } from "../features/tickets/TicketsPage";
import { CreateEventPage } from "../features/organizer/CreateEventPage";
import { EditEventPage } from "../features/organizer/EditEventPage";
import { OrganizerEventPage } from "../features/organizer/OrganizerEventPage";
import { OrganizerEventsPage } from "../features/organizer/OrganizerEventsPage";
import { RequireOrganizer } from "../features/organizer/RequireOrganizer";
import { PrivacyPage } from "../features/legal/PrivacyPage";
import { TermsPage } from "../features/legal/TermsPage";
import { WaitingRoomPage } from "../features/waiting-room/WaitingRoomPage";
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
      { path: "events/:id", element: <EventPage /> },
      { path: "demo", element: <DemoPage /> },
      { path: "claim", element: <ClaimTicketPage /> },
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
      {
        // Visitors are asked to sign in first, and then come back
        element: <RequireAuth />,
        children: [
          { path: "events/:id/waiting-room", element: <WaitingRoomPage /> },
          { path: "account", element: <AccountPage /> },
          { path: "bookings", element: <BookingsPage /> },
          { path: "bookings/:id", element: <BookingPage /> },
          { path: "tickets", element: <TicketsPage /> },
          { path: "tickets/:id", element: <TicketPage /> },
          {
            element: <RequireOrganizer />,
            children: [
              { path: "organizer", element: <OrganizerEventsPage /> },
              { path: "organizer/events/new", element: <CreateEventPage /> },
              { path: "organizer/events/:id", element: <OrganizerEventPage /> },
              { path: "organizer/events/:id/edit", element: <EditEventPage /> },
              { path: "organizer/events/:id/check-in", element: <CheckInPage /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
