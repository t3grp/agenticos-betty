import { cleanup, render } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { heldNames, loadHeldCopy, wholeWord } from "@/lib/betty/account-vision-held-copy";
import { ACCOUNT_VISION_ROWS_ENV } from "@/lib/betty/account-vision-rows";
import { BettyWhatsNew } from "./betty-whats-new";

vi.mock("@/lib/betty/server-translations", () => ({
  getBettyTranslator: async (namespace: string) =>
    createTranslator({ locale: "en", messages, namespace: namespace as "betty.whatsNew" }),
}));

const HELD_KEY = "betty.whatsNew.updates.872.body";
const held = loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "true" });
const updates = [{ id: 872, kind: "fix", date: "2026-10-20" }];

afterEach(cleanup);

describe("BettyWhatsNew held copy", () => {
  it("shows the neutral update body and no held name while the flag is off", async () => {
    const { container } = render(await BettyWhatsNew({ updates, heldCopy: null }));
    expect(container.textContent).toContain(messages.betty.whatsNew.updates["872"].body);
    for (const name of heldNames()) expect(container.textContent).not.toMatch(wholeWord(name));
  });

  it("shows the real update body once the flag is on", async () => {
    const { container } = render(await BettyWhatsNew({ updates, heldCopy: held }));
    expect(held?.[HELD_KEY]).toBeTruthy();
    expect(container.textContent).toContain(held?.[HELD_KEY]);
    expect(container.textContent).not.toContain(messages.betty.whatsNew.updates["872"].body);
  });
});
