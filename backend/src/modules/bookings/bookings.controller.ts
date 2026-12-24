import type { Request, Response } from "express";
import { sendSuccess } from "../../lib/response.js";
import { currentUser } from "../../middleware/authenticate.js";
import type { BookingDTO } from "./bookings.dto.js";
import { bookingsService } from "./bookings.service.js";
import type { HoldSeatsInput, ListBookingsQuery } from "./bookings.validator.js";

type IdRequest = Request<{ id: string }>;

/** Express passes rejected promises to the error middleware, so nothing is caught here. */
export class BookingsController {
  /** POST /api/events/:id/holds */
  hold = async (req: IdRequest, res: Response): Promise<void> => {
    const { seatIds } = req.body as HoldSeatsInput;
    const booking = await bookingsService.holdSeats(currentUser(req).id, req.params.id, seatIds);
    sendSuccess<BookingDTO>(res, booking, 201);
  };

  /** GET /api/bookings */
  listOwn = async (req: Request, res: Response): Promise<void> => {
    const { eventId } = res.locals.validatedQuery as ListBookingsQuery;
    const bookings = await bookingsService.listOwn(currentUser(req).id, eventId);
    sendSuccess<BookingDTO[]>(res, bookings);
  };

  /** GET /api/bookings/:id */
  getOwn = async (req: IdRequest, res: Response): Promise<void> => {
    sendSuccess<BookingDTO>(res, await bookingsService.getOwn(req.params.id, currentUser(req).id));
  };

  /** DELETE /api/bookings/:id */
  cancel = async (req: IdRequest, res: Response): Promise<void> => {
    sendSuccess<BookingDTO>(res, await bookingsService.cancel(req.params.id, currentUser(req).id));
  };
}

export const bookingsController = new BookingsController();
