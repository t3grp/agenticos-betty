import { fileURLToPath } from "node:url";

export const SYNTHETIC_PRIVATE_COPY_ENV = {
  BETTY_ACCOUNT_VISION_ROWS: "true",
  BETTY_PRIVATE_MESSAGES_FILE: fileURLToPath(
    new URL("./held-copy.synthetic.json", import.meta.url),
  ),
  BETTY_PRIVATE_SINGAPORE_ROWS_FILE: fileURLToPath(
    new URL("./account-vision-rows.synthetic.json", import.meta.url),
  ),
};
