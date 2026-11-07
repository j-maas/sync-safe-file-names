import { expect } from "@jest/globals";

export type Result<Data, Error extends { code: string }> =
	| Success<Data>
	| Failure<Error>;

export type Success<Data> = {
	success: true;
	data: Data;
};

export type Failure<Error extends { code: string }> = {
	success: false;
	error: Error;
};

export function success<Data, Error extends { code: string }>(
	data: Data,
): Result<Data, Error> {
	return {
		success: true,
		data,
	};
}

export function failure<Data, Error extends { code: string }>(
	error: Error,
): Result<Data, Error> {
	return {
		success: false,
		error,
	};
}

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
