import { getSyncEpoch } from './session-epoch';

export type RequestToken = { generation: number; sessionKey: string; epoch: number };

export function createRequestGuard() {
  let generation = 0;
  let sessionKey = '';

  return {
    setSession(key: string) {
      if (key !== sessionKey) {
        sessionKey = key;
        generation += 1;
      }
    },
    next(): RequestToken {
      generation += 1;
      return { generation, sessionKey, epoch: getSyncEpoch() };
    },
    isLive(token: RequestToken) {
      return token.generation === generation && token.sessionKey === sessionKey && token.epoch === getSyncEpoch();
    },
  };
}
