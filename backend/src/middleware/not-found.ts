import { NotFoundError } from "../errors/app.error.js";

export function notFound(): never {
  throw new NotFoundError("Nothing was found at this address");
}
