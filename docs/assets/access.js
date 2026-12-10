/**
 * Bocado Incógnito · Alquimia y Memoria
 * Ruta 1 (/): Protocolo de Desclasificación · Edición 00 (Acceso Encriptado T - 48h).
 */

import {
  normalizeSharedKeyword,
  decryptWithPassword,
  isWebCryptoAvailable,
} from './crypto.js';

const VAULT_URL = './data/vault.enc.json';
const DECRYPT_ANIM_MS = 1700;
const SCRAMBLE_CHARS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ#%*+';
const DEFAULT_EASTER_EGG =
  'Buen intento. La curiosidad es el mejor ingrediente en esta mesa. Alquimia y Memoria te espera.';

const stageEl = document.getElementById('access-stage');

const state = {
  vault: null,
  vaultError: null,
  easterEggLogged: false,
  isDecrypting: false,
  activeAnimCancel: null,
};

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (key === 'className') {
      node.className = value;
    } else if (key === 'textContent') {
      node.textContent = value;
    } else if (key === 'dataset') {
      for (const [dKey, dVal] of Object.entries(value)) {
        node.dataset[dKey] = dVal;
      }
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in node && key !== 'list' && key !== 'form') {
      node[key] = value;
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const childList = Array.isArray(children) ? children : [children];
  for (const child of childList) {
    if (child === null || child === undefined) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function sanitizeExternalUrl(rawUrl) {
  if (!rawUrl) return null;
  const trimmed = String(rawUrl).trim();
  if (/^(https?:\/\/|waze:\/\/)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function emitConsoleEasterEgg(vault) {
  if (state.easterEggLogged) return;
  state.easterEggLogged = true;
  const message =
    typeof vault?.consoleEasterEgg === 'string' && vault.consoleEasterEgg.trim()
      ? vault.consoleEasterEgg.trim()
      : DEFAULT_EASTER_EGG;

  console.log(
    '%c BOCADO INCÓGNITO // ALQUIMIA Y MEMORIA %c\n%s',
    'background:#111111;color:#D4AF37;border:1px solid #D4AF37;padding:4px 8px;font-family:monospace;font-weight:bold;',
    'color:#A79E8F;font-family:monospace;font-size:12px;line-height:1.6;',
    message
  );
}

async function loadVault() {
  try {
    const response = await fetch(VAULT_URL, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    state.vault = data;
    state.vaultError = null;
    emitConsoleEasterEgg(data);
    return data;
  } catch (err) {
    state.vaultError = err;
    emitConsoleEasterEgg(null);
    return null;
  }
}

async function decryptSharedVault(vault, rawInput) {
  const keyword = normalizeSharedKeyword(rawInput);
  if (!keyword) {
    throw new Error('EMPTY_KEY');
  }

  if (vault?.mode && vault.mode !== 'shared') {
    throw new Error('UNSUPPORTED_VAULT_MODE');
  }

  const saltB64 = vault?.saltB64 ?? vault?.salt;
  const ivB64 = vault?.ivB64 ?? vault?.iv;
  const ctB64 = vault?.ctB64 ?? vault?.ct;
  const iterations = Number(vault?.iterations ?? 250000);

  if (!saltB64 || !ivB64 || !ctB64) {
    throw new Error('EMPTY_VAULT');
  }

  const plaintext = await decryptWithPassword({
    password: keyword,
    saltB64,
    ivB64,
    ctB64,
    iterations,
  });

  return JSON.parse(plaintext);
}

function buildCryptoWarningBanner() {
  return el('div', { className: 'notice notice--warning', role: 'alert' }, [
    el('p', {
      className: 'notice__title',
      textContent: 'Contexto Seguro Requerido',
    }),
    el('p', {
      className: 'notice__body',
      textContent:
        'Tu navegador no habilitó Web Crypto API (crypto.subtle) en este origen. Abre esta página mediante HTTPS (GitHub Pages) o localhost para descifrar las coordenadas.',
    }),
  ]);
}

function renderEntryForm({ errorMessage = '', prefill = '' } = {}) {
  if (state.activeAnimCancel) {
    state.activeAnimCancel();
    state.activeAnimCancel = null;
  }

  const cryptoReady = isWebCryptoAvailable();
  const feedbackEl = el('div', {
    className: errorMessage ? 'notice notice--error' : 'sr-only',
    role: 'status',
    'aria-live': 'polite',
  });
  if (errorMessage) {
    feedbackEl.appendChild(
      el('p', { className: 'notice__body', textContent: errorMessage })
    );
  }

  const inputEl = el('input', {
    id: 'access-key-input',
    className: 'field__input',
    type: 'text',
    name: 'accessKey',
    value: prefill,
    placeholder: 'Ingresa la palabra clave',
    autocapitalize: 'none',
    autocomplete: 'off',
    autocorrect: 'off',
    spellcheck: false,
    disabled: !cryptoReady,
  });

  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn--primary',
    textContent: 'DESENCRIPTAR COORDENADAS',
    disabled: !cryptoReady,
  });

  const formEl = el(
    'form',
    {
      className: 'access-form',
      noValidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        handleSubmit(inputEl.value);
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', {
          className: 'field__label',
          htmlFor: 'access-key-input',
          textContent: 'Palabra Clave de Acceso',
        }),
        inputEl,
        el('p', {
          className: 'field__hint',
          textContent:
            'Introduce la palabra clave compartida en tu invitación. Se ignoran mayúsculas, minúsculas y espacios.',
        }),
      ]),
      feedbackEl,
      submitBtn,
    ]
  );

  const cardEl = el('article', { className: 'panel panel--accent' }, [
    el('p', {
      className: 'panel__eyebrow',
      textContent: 'ACCESO CIFRADO · EDICIÓN 00 · T - 48 HORAS',
    }),
    el('h2', {
      className: 'panel__heading',
      textContent: 'Desclasificación de Coordenadas',
    }),
    el('p', {
      className: 'panel__lead',
      textContent:
        'Las coordenadas exactas del encuentro permanecen cifradas en esta página. Introduce la palabra clave compartida para revelarlas únicamente en tu dispositivo.',
    }),
    formEl,
  ]);

  const wrapper = el('div', { className: 'stack' }, [
    !cryptoReady ? buildCryptoWarningBanner() : null,
    cardEl,
  ]);

  stageEl.replaceChildren(wrapper);
  if (cryptoReady && !errorMessage) {
    inputEl.focus({ preventScroll: true });
  }
}

function scrambleString(target, revealRatio) {
  const lockedCount = Math.floor(target.length * revealRatio);
  let output = '';
  for (let i = 0; i < target.length; i += 1) {
    const ch = target[i];
    if (i < lockedCount || ch === ' ') {
      output += ch;
    } else {
      const idx = Math.floor(Math.random() * SCRAMBLE_CHARS.length);
      output += SCRAMBLE_CHARS[idx];
    }
  }
  return output;
}

function runDecryptionTelemetry(iterationsCount) {
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const durationMs = reduceMotion ? 700 : DECRYPT_ANIM_MS;

  const targets = [
    {
      label: 'DERIVACIÓN DE LLAVE',
      text: `PBKDF2-SHA256 · ${Number(iterationsCount || 250000).toLocaleString('es-CO')} ITERACIONES`,
      startAt: 0.0,
      endAt: 0.52,
    },
    {
      label: 'MÓDULO DE CIFRADO',
      text: 'AES-256-GCM · VERIFICANDO INTEGRIDAD',
      startAt: 0.25,
      endAt: 0.78,
    },
    {
      label: 'EXPEDIENTE DEL ENCUENTRO',
      text: 'COORDENADAS Y PASSPHRASE LISTOS',
      startAt: 0.55,
      endAt: 1.0,
    },
  ];

  const percentEl = el('span', {
    className: 'telemetry__percent',
    textContent: '0%',
  });
  const fillEl = el('div', { className: 'telemetry__fill' });
  const valueEls = targets.map(() =>
    el('div', {
      className: 'telemetry__cipher',
      textContent: scrambleString('000000000000000000000000', 0),
    })
  );

  const rows = targets.map((item, idx) =>
    el('div', { className: 'telemetry__row' }, [
      el('span', { className: 'telemetry__label', textContent: item.label }),
      valueEls[idx],
    ])
  );

  const panel = el('article', { className: 'panel panel--accent telemetry' }, [
    el('div', { className: 'telemetry__header' }, [
      el('span', { className: 'telemetry__status' }, [
        el('span', { className: 'telemetry__pulse', 'aria-hidden': 'true' }),
        'DESCIFRANDO EN MEMORIA',
      ]),
      percentEl,
    ]),
    el('div', { className: 'telemetry__track' }, [fillEl]),
    el('div', { className: 'telemetry__rows' }, rows),
  ]);

  stageEl.replaceChildren(panel);

  let rafId = null;
  let cancelled = false;

  const promise = new Promise((resolve) => {
    const startTime = performance.now();

    function frame(now) {
      if (cancelled) {
        resolve(false);
        return;
      }
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      percentEl.textContent = `${Math.round(progress * 100)}%`;
      fillEl.style.width = `${(progress * 100).toFixed(1)}%`;

      targets.forEach((item, idx) => {
        if (progress < item.startAt) {
          valueEls[idx].textContent = scrambleString(item.text, 0);
        } else if (progress >= item.endAt) {
          valueEls[idx].textContent = item.text;
        } else {
          const localRatio =
            (progress - item.startAt) / Math.max(0.01, item.endAt - item.startAt);
          valueEls[idx].textContent = scrambleString(item.text, localRatio);
        }
      });

      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        resolve(true);
      }
    }

    rafId = requestAnimationFrame(frame);
  });

  state.activeAnimCancel = () => {
    cancelled = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
  };

  return promise;
}

function renderRevealedDossier(payload) {
  const mapsUrl = sanitizeExternalUrl(payload.googleMapsUrl);
  const wazeUrl = sanitizeExternalUrl(payload.wazeUrl);

  const mapButtons = [];
  if (mapsUrl) {
    mapButtons.push(
      el('a', {
        className: 'btn btn--primary',
        href: mapsUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        textContent: 'Abrir en Google Maps',
      })
    );
  }
  if (wazeUrl) {
    mapButtons.push(
      el('a', {
        className: 'btn btn--outline',
        href: wazeUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        textContent: 'Abrir en Waze',
      })
    );
  }

  const greetingCard = el('article', { className: 'panel panel--accent reveal-enter' }, [
    el('div', { className: 'guest-header' }, [
      el('span', {
        className: 'badge',
        textContent: payload.editionBadge || 'EDICIÓN 00 · GÉNESIS',
      }),
      el('h2', {
        className: 'guest-header__name',
        textContent: payload.greetingTitle || 'Coordenadas Desclasificadas',
      }),
      el('p', {
        className: 'guest-header__greeting',
        textContent:
          payload.greetingBody ||
          'Coordenadas desclasificadas localmente. Guarda esta información para tu llegada.',
      }),
    ]),
  ]);

  const coordinatesCard = el('article', { className: 'panel reveal-enter' }, [
    el('div', { className: 'stack stack--tight' }, [
      el('div', { className: 'info-block' }, [
        el('p', { className: 'info-block__kicker', textContent: 'COORDENADAS DEL ENCUENTRO' }),
        el('h3', {
          className: 'info-block__title',
          textContent: payload.venueName || 'Sede Confidencial',
        }),
        el('p', {
          className: 'info-block__value',
          textContent: payload.address || '',
        }),
        payload.city
          ? el('p', { className: 'info-block__sub', textContent: payload.city })
          : null,
      ]),
      mapButtons.length > 0 ? el('div', { className: 'btn-grid' }, mapButtons) : null,
    ]),
  ]);

  const scheduleCard = el('article', { className: 'panel reveal-enter' }, [
    el('p', { className: 'info-block__kicker', textContent: 'HORARIO Y PUNTUALIDAD' }),
    el('div', { className: 'schedule-grid' }, [
      el('div', { className: 'schedule-stat' }, [
        el('span', { className: 'schedule-stat__label', textContent: 'FECHA' }),
        el('span', {
          className: 'schedule-stat__value',
          textContent: payload.dateLabel || '',
        }),
      ]),
      el('div', { className: 'schedule-stat' }, [
        el('span', { className: 'schedule-stat__label', textContent: 'APERTURA / LLEGADA' }),
        el('span', {
          className: 'schedule-stat__value',
          textContent: payload.arrivalTime || '',
        }),
      ]),
    ]),
    el('div', { className: 'info-block info-block--highlight' }, [
      el('div', { className: 'punctuality-alert' }, [
        el('p', {
          className: 'punctuality-alert__title',
          textContent: payload.punctualityTitle || 'Protocolo de Puntualidad',
        }),
        el('p', {
          className: 'punctuality-alert__note',
          textContent: payload.punctualityNote || '',
        }),
      ]),
    ]),
  ]);

  const passphraseCard = el('article', { className: 'panel panel--accent reveal-enter' }, [
    el('div', { className: 'passphrase-box' }, [
      el('p', {
        className: 'info-block__kicker',
        textContent: 'PASSPHRASE DE PUERTA',
      }),
      el('p', {
        className: 'passphrase-box__value',
        textContent: payload.passphrase ? `«${payload.passphrase}»` : '',
      }),
    ]),
    payload.dressNote
      ? el('p', {
          className: 'info-block__sub',
          textContent: payload.dressNote,
        })
      : null,
  ]);

  const resetRow = el('div', { className: 'stack' }, [
    el('button', {
      type: 'button',
      className: 'btn btn--ghost',
      textContent: 'Bloquear nuevamente',
      onClick: () => renderEntryForm(),
    }),
  ]);

  stageEl.replaceChildren(
    el('div', { className: 'stack' }, [
      greetingCard,
      coordinatesCard,
      scheduleCard,
      passphraseCard,
      resetRow,
    ])
  );
}

async function handleSubmit(rawInput) {
  if (state.isDecrypting) return;

  if (!isWebCryptoAvailable()) {
    renderEntryForm({
      prefill: rawInput,
      errorMessage:
        'Web Crypto API requiere una conexión HTTPS (GitHub Pages) o localhost.',
    });
    return;
  }

  const normalized = normalizeSharedKeyword(rawInput);
  if (!normalized) {
    renderEntryForm({
      errorMessage:
        'Ingresa la palabra clave de acceso enviada por WhatsApp para continuar.',
    });
    return;
  }

  state.isDecrypting = true;

  try {
    const vault = state.vault ?? (await loadVault());
    if (!vault) {
      renderEntryForm({
        prefill: rawInput,
        errorMessage:
          'No pudimos cargar la bóveda cifrada en este momento. Verifica tu conexión e inténtalo de nuevo.',
      });
      return;
    }

    const animPromise = runDecryptionTelemetry(vault.iterations ?? 250000);
    const decryptPromise = decryptSharedVault(vault, rawInput);

    const [payload] = await Promise.all([decryptPromise, animPromise]);
    renderRevealedDossier(payload);
  } catch (err) {
    if (state.activeAnimCancel) {
      state.activeAnimCancel();
      state.activeAnimCancel = null;
    }

    let message =
      'Palabra clave incorrecta. Verifica el código enviado por WhatsApp (revisa ceros y letras) e inténtalo de nuevo.';
    if (err?.message === 'EMPTY_VAULT' || err?.message === 'UNSUPPORTED_VAULT_MODE') {
      message =
        'La bóveda de acceso aún no está disponible en este formato. Inténtalo más tarde.';
    } else if (err?.name === 'WebCryptoUnavailableError') {
      message =
        'Este navegador no permite Web Crypto API en un origen inseguro. Usa HTTPS o localhost.';
    }

    renderEntryForm({ prefill: rawInput, errorMessage: message });
  } finally {
    state.isDecrypting = false;
  }
}

async function bootstrap() {
  renderEntryForm();
  await loadVault();
}

bootstrap();
