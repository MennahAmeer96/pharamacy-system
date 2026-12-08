// deliveries.js – logic for deliveries.html (assistant / manager).
// Same invoice builder as Sales; the page has no order-type switch, so every order is a delivery
// and needs a driver name. Orders are saved as "pending" (see invoice.js).
import { initPage } from "./ui.js";
import { setupInvoiceBuilder } from "./invoice.js";

// Run the page guard, then start the invoice builder.
const user = await initPage("deliveries");
await setupInvoiceBuilder(user);
