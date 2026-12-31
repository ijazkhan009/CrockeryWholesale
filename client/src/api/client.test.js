import { describe, expect, test } from "vitest";
import { apiErrorMessage } from "./client";

describe("apiErrorMessage", () => {
  test("returns a plain string error message as-is", () => {
    const err = { response: { data: { error: "Customer not found." } } };
    expect(apiErrorMessage(err)).toBe("Customer not found.");
  });

  test("flattens a Zod fieldErrors shape into a readable string", () => {
    const err = {
      response: {
        data: { error: { fieldErrors: { amount: ["Required"], customerId: ["Expected number"] } } },
      },
    };
    expect(apiErrorMessage(err)).toBe("Required, Expected number");
  });

  test("falls back to a generic message with no response body", () => {
    expect(apiErrorMessage({})).toBe("Something went wrong talking to the server.");
    expect(apiErrorMessage(undefined)).toBe("Something went wrong talking to the server.");
  });

  test("falls back to a generic message for an unrecognized error shape", () => {
    const err = { response: { data: { error: { somethingElse: true } } } };
    expect(apiErrorMessage(err)).toBe("Something went wrong.");
  });
});
