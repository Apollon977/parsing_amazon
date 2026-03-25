import { createAmazonSession, describeAmazonSession } from '../index.js';

export function createManualAmazonSession(overrides = {}) {
  return createAmazonSession(overrides);
}

export function describeManualSession(session) {
  return describeAmazonSession(session);
}
