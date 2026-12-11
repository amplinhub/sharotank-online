/* Только внешний iframe портала. Вложенное окно мира матча сюда не подключается. */
if (!matchView && window.parent !== window && new URLSearchParams(location.search).get('portal') === '1') {
  let lastPortalPlayer;
  const sendPortalPlayer = (force = false) => {
    const payload = DRV.nick ? {
      nickname: DRV.nick,
      score: drvScore(),
      skinColor: css(PALETTES[PAL].accent),
      favoriteTank: CHASSIS[UP.tank]?.name || ''
    } : null;
    const signature = JSON.stringify(payload);
    if (force || signature !== lastPortalPlayer) {
      lastPortalPlayer = signature;
      window.parent.postMessage({ type: 'AMPLIN_PLAYER_UPDATE', payload }, location.origin);
    }
  };
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin) return;
    if (event.data?.type === 'AMPLIN_PORTAL_HELLO') {
      window.parent.postMessage({ type: 'AMPLIN_GAME_READY' }, location.origin);
      sendPortalPlayer(true);
    }
    if (event.data?.type === 'AMPLIN_OPEN_PROFILE') {
      if (!DRV.nick) DRVUI.mode = 'login';
      drvOpen();
    }
  });
  setInterval(sendPortalPlayer, 1000);
}
