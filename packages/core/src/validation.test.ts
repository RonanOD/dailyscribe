import { describe, expect, it } from "vitest";
import { emailMatchers, isEmailShaped, isKindleAddress, isDisposableEmail } from "./validation";

describe("isEmailShaped", () => {
  it("accepts ordinary addresses", () => {
    expect(isEmailShaped("reader@kindle.com")).toBe(true);
    expect(isEmailShaped("  a.b+tag@example.co.uk  ")).toBe(true);
  });
  it("rejects malformed input", () => {
    for (const bad of ["", "notanemail", "no@domain", "a b@example.com", "two@@example.com"]) {
      expect(isEmailShaped(bad), bad).toBe(false);
    }
  });
});

describe("isKindleAddress", () => {
  it("recognises Kindle document domains", () => {
    expect(isKindleAddress("me@kindle.com")).toBe(true);
    expect(isKindleAddress("me@free.kindle.com")).toBe(true);
    expect(isKindleAddress("ME@Kindle.com")).toBe(true);
  });
  it("returns false for anything else", () => {
    expect(isKindleAddress("me@gmail.com")).toBe(false);
    expect(isKindleAddress("not-an-email")).toBe(false);
  });
});

describe("isDisposableEmail", () => {
  it("flags throwaway inboxes, including subdomains and odd casing", () => {
    for (const e of ["ssrf992176@maildrop.cc", "x@InboxKitten.com", "dsprobe01@mailto.plus", "a@mailinator.com", "a@sub.yopmail.com", "a@mail.tm"]) {
      expect(isDisposableEmail(e), e).toBe(true);
    }
  });

  it("allows ordinary and privacy-forwarding addresses", () => {
    for (const e of ["someone@gmail.com", "a@yahoo.com", "a@proton.me", "a@anonaddy.me", "a@gmail.tm", "a@notmaildrop.cc", "no-at-sign"]) {
      expect(isDisposableEmail(e), e).toBe(false);
    }
  });
});

describe("emailMatchers", () => {
  const matches = (stored: string, address: string) => emailMatchers([address]).some((re) => re.test(stored));
  it("ignores case", () => {
    expect(matches("Jane.Doe_12@Kindle.com", "jane.doe_12@kindle.com")).toBe(true);
  });
  it("matches the whole address literally", () => {
    expect(matches("janeXdoe@kindle.com", "jane.doe@kindle.com")).toBe(false);
    expect(matches("xjane@kindle.com", "jane@kindle.com")).toBe(false);
    expect(matches("jane@kindle.com.au", "jane@kindle.com")).toBe(false);
    expect(matches("Jane+Tag@kindle.com", "jane+tag@kindle.com")).toBe(true);
  });
});
