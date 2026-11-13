import { expect } from "@jest/globals";
import { Result } from "./result";

export function unwrapSuccess<S, E extends { code: string }>(
	result: Result<S, E>,
): S {
	if (result.success) {
		return result.data;
	} else {
		expect(result).toMatchObject({ success: true });
		// To satisfy TypeScript:
		return undefined as S;
	}
}

export function expectFailure<S, E extends { code: string }>(
	result: Result<S, E>,
): void {
	expect(result).toMatchObject({ success: false });
}
