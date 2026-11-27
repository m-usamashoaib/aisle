import { RETURN_WINDOW_DAYS } from "./rules";

export const POLICY_TOPICS = ["returns", "exchanges", "cancellations", "shipping", "sizing", "payments"] as const;
export type PolicyTopic = (typeof POLICY_TOPICS)[number];

export const POLICIES: Record<PolicyTopic, string> = {
  returns: `Unworn items can be returned within ${RETURN_WINDOW_DAYS} days of delivery for a full refund to the original payment method. Return shipping is free with the prepaid label we email. Refunds are issued within 5 business days of the return arriving. Final-sale and clearance items can't be returned or exchanged.`,
  exchanges: `Items can be exchanged for a different size or colour of the same product within ${RETURN_WINDOW_DAYS} days of delivery, or while the order is still in transit, as long as the replacement is in stock. The replacement is reserved straight away and ships once the original is scanned by the carrier. To swap for a different product, return the item and place a new order.`,
  cancellations: "Orders can be cancelled until they ship, usually within 24 hours of being placed. After that, the order can be returned once it arrives.",
  shipping: "Standard shipping (3-5 business days) is free on orders over $75, otherwise $6. Express (1-2 business days) is $15. Every order gets a UPS tracking number when it ships. We currently ship within the US and Canada.",
  sizing: "Tops and jackets are true to size with a regular fit; the Harbor Hoodie runs slightly relaxed, so size down for a closer fit. Field Chinos use waist sizes in inches. If you're between sizes, choose the larger size for layering.",
  payments: "We accept Visa, Mastercard, American Express, PayPal and Apple Pay. Customer support never asks for card details in chat.",
};
