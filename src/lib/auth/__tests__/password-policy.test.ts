import { describe, it, expect } from "vitest";
import {
  MIN_PASSWORD_LENGTH,
  validatePassword,
  passwordStrength,
} from "../password-policy";

describe("validatePassword", () => {
  it("accepts a strong 12+ character password", () => {
    expect(validatePassword("Correct-Horse-42!").valid).toBe(true);
  });

  it("rejects passwords shorter than 12 characters", () => {
    const result = validatePassword("Short1!");
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("12"))).toBe(true);
  });

  it("rejects passwords missing a character class", () => {
    expect(validatePassword("alllowercase123!").valid).toBe(false);
    expect(validatePassword("ALLUPPERCASE123!").valid).toBe(false);
    expect(validatePassword("NoDigitsHere!!").valid).toBe(false);
    expect(validatePassword("NoSymbols12345").valid).toBe(false);
  });

  it("rejects common passwords even when they meet the classes", () => {
    expect(validatePassword("Password123!").valid).toBe(false);
  });

  it("rejects passwords containing 'elecora' or the email name", () => {
    expect(validatePassword("Elecora-Rules-1!").valid).toBe(false);
    expect(validatePassword("Mushahid-99!!", "mushahid@example.com").valid).toBe(false);
  });

  it("requires at least 12 characters", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
  });
});

describe("passwordStrength", () => {
  it("rates an empty password as Weak", () => {
    expect(passwordStrength("").label).toBe("Weak");
  });

  it("rates a short password as Weak", () => {
    expect(passwordStrength("abc").label).toBe("Weak");
  });

  it("rates a long mixed password as Strong", () => {
    expect(passwordStrength("Correct-Horse-42!").label).toBe("Strong");
  });

  it("rates a common password as Weak no matter its length", () => {
    expect(passwordStrength("password123!").label).toBe("Weak");
  });
});
