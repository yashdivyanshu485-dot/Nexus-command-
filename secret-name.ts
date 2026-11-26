// Pure helper shared by the server (default for new variables) and the UI (pre-ticks the checkbox).
const SECRET_NAME_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|ACCESS_?KEY|_KEY$|^KEY$|DSN|DATABASE_URL|CONNECTION_STRING)/i;

/** True when a variable name suggests its value is sensitive. Errs on the side of masking. */
export const looksSecret = (key: string) => SECRET_NAME_RE.test(key);
