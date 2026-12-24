import { Transform } from "class-transformer";

/** Trims before validation, so whitespace-only values fail MinLength. */
export const Trim = () => Transform(({ value }) => (typeof value === "string" ? value.trim() : value));
