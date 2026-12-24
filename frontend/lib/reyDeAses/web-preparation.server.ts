import { after } from "next/server";
import { EARLY_ACCOUNT_HEADER, handleTemplate7Prepare } from "./preparation-issue.server";

// Only the signed gateway dispatcher supplies the optional source. The public
// route cannot opt into gateway attribution via headers or the request body.
export function issueWebPreparation(request: Request, verifiedLandingSource?: string) {
  return handleTemplate7Prepare(request, process.env, Date.now(), (token, proof) => {
    after(async () => {
      const { handleTemplate7PreparationAccount } = await import("./preparation.server");
      await handleTemplate7PreparationAccount(new Request("https://template7.internal/api/template7/preparations/account", {
        method: "POST",
        headers: { "Content-Type": "application/json", [EARLY_ACCOUNT_HEADER]: proof },
        body: JSON.stringify({ token }),
      }));
    });
  }, false, verifiedLandingSource);
}
