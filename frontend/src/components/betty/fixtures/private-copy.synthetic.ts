import { fileURLToPath } from "node:url";

export const SYNTHETIC_PRIVATE_COPY_ENV = {
  BETTY_ACCOUNT_VISION_ROWS: "true",
  BETTY_HELD_NAMES_FILE: fileURLToPath(new URL("./held-copy.synthetic.json", import.meta.url)),
  BETTY_HELD_SINGAPORE_ROWS_FILE: fileURLToPath(
    new URL("./account-vision-rows.synthetic.json", import.meta.url),
  ),
};
