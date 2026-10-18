import type { Config } from '../config/env.js';

/** Optional parts of the product; each can be switched off as a whole. */
export interface Features {
  store: boolean;
  plans: boolean; // membership plans and sponsoring shelter pets
  ai: boolean; // the assistant is also off when no provider key is set
}

export const featuresOf = (config: Config): Features => ({
  store: !config.PILOT_MODE,
  plans: !config.PILOT_MODE,
  ai: !config.PILOT_MODE,
});
