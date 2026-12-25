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
    next() {
      generation += 1;
      return { generation, sessionKey };
    },
    isLive(token: { generation: number; sessionKey: string }) {
      return token.generation === generation && token.sessionKey === sessionKey;
    },
  };
}
