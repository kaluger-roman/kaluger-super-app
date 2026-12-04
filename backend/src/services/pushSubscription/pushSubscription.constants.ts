// A call notification goes to every device of the recipient at once, so the number of devices
// bounds the outgoing requests one call makes.
export const MAX_PUSH_SUBSCRIPTIONS_PER_OWNER = 10;
export const MAX_PUSH_SUBSCRIPTION_BIND_ATTEMPTS = 3;
