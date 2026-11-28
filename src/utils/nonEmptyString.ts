import { failure, Result, success } from "./result";
import * as z from "zod/mini";

export class NonEmptyString {
	private constructor(private raw: string) {}

	static fromString(raw: string): Result<NonEmptyString, Error> {
		if (raw.length === 0) {
			return failure({ code: "empty-string" });
		} else {
			return success(new NonEmptyString(raw));
		}
	}

	static fromStringOrThrow(raw: string): NonEmptyString {
		const result = NonEmptyString.fromString(raw);
		if (result.success) {
			return result.data;
		} else {
			throw new Error("Expected a non-empty string.");
		}
	}

	unpack(): string {
		return this.raw;
	}
}

export type Error = {
	code: "empty-string";
};

export const nonEmptyCodec = z.codec(
	z.string().check(z.minLength(1)),
	z.custom<NonEmptyString>((value) => value instanceof NonEmptyString),
	{
		encode: (nonEmpty) => nonEmpty.unpack(),
		decode: (raw) => {
			const result = NonEmptyString.fromString(raw);
			if (result.success) {
				return result.data;
			} else {
				throw new Error("Zod's nonempty validation failed.");
			}
		},
	},
);
