// sales.js – logic for sales.html (pharmacist / manager).
// All the real work (search, invoice, checkout, pending deliveries) lives in invoice.js.
import { initPage } from "./ui.js";
import { setupInvoiceBuilder } from "./invoice.js";

// Run the page guard, then start the invoice builder.
const user = await initPage("sales");
await setupInvoiceBuilder(user);
