/**
 * Bocado Incógnito · Alquimia y Memoria
 * Ruta 2 (/genesis/): Bóveda Digital de Miembros Fundadores (Edición 00 - Génesis).
 */

import {
  normalizeManualToken,
  sha256Hex,
  decryptWithPassword,
  decryptWithRawKey,
  isWebCryptoAvailable,
} from './crypto.js';

const GENESIS_URL = '../data/genesis.enc.json';
const GALLERY_URL = '../data/gallery.json';
const DEFAULT_PENDING_GALLERY_MSG =
  'Procesando archivos de la velada... disponible en 48h.';
const LOCKED_MENU_NOTICE =
  'El Menú Ver. 1.0.3 se desclasificará automáticamente el 12 de diciembre a las 12:00 horas.';

const stageEl = document.getElementById('genesis-stage');

const urlParams = new URLSearchParams(window.location.search);
const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const initialH16 = (urlParams.get('h') || '').trim().toLowerCase();
const isPreview = urlParams.get('preview') === '1';
const initialVaultKeyFromHash = (hashParams.get('k') || '').trim();

const state = {
  genesisData: null,
  galleryData: null,
  activeH16: initialH16,
  vaultKeyB64Url: initialVaultKeyFromHash,
  verifiedFounder: null,
  verifiedGeneral: false,
  countdownTimerId: null,
  isBusy: false,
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
  if (/^(https?:\/\/|\.\.?\/)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function applySwatchBackground(swatchEl, rawSwatch) {
  let candidate = '';
  if (Array.isArray(rawSwatch) && rawSwatch.length >= 2) {
    candidate = `linear-gradient(135deg, ${rawSwatch[0]} 0%, ${rawSwatch[1]} 100%)`;
  } else if (typeof rawSwatch === 'string') {
    candidate = rawSwatch.trim();
  }

  const safePattern = /^[#a-zA-Z0-9\s,%().-]+$/;
  const hasForbidden = /url\(|expression\(/i.test(candidate);

  if (candidate && safePattern.test(candidate) && !hasForbidden) {
    swatchEl.style.background = candidate;
  } else {
    swatchEl.style.background = '#2A251B';
  }
}

function formatSeatNumber(seatNumber, totalSeats) {
  const seat = String(seatNumber ?? '--').padStart(2, '0');
  const total = String(totalSeats ?? '--').padStart(2, '0');
  return `SILLA ${seat} / ${total}`;
}

function deriveShortHash(founder) {
  if (founder?.hashShort) return String(founder.hashShort);
  const full =
    founder?.fullHash ?? founder?.hashFull ?? founder?.sha256 ?? founder?.hash ?? '';
  const clean = String(full).trim();
  if (clean.length >= 12) {
    return `${clean.slice(0, 6).toUpperCase()}...${clean.slice(-4).toUpperCase()}`;
  }
  return clean ? clean.toUpperCase() : 'VERIFICADO';
}

function getFullHash(founder) {
  return String(
    founder?.fullHash ??
      founder?.hashFull ??
      founder?.sha256 ??
      founder?.hash ??
      founder?.hashShort ??
      ''
  ).trim();
}

function computeIsUnlocked(genesisData) {
  const unlockTimestamp = Date.parse(genesisData?.unlockAt);
  const hasValidUnlockTime = !Number.isNaN(unlockTimestamp);
  const hasKeyInHash = Boolean(initialVaultKeyFromHash);
  return (
    (hasValidUnlockTime && Date.now() >= unlockTimestamp) ||
    (isPreview && hasKeyInHash)
  );
}

function clearCountdownTimer() {
  if (state.countdownTimerId !== null) {
    clearInterval(state.countdownTimerId);
    state.countdownTimerId = null;
  }
}

function formatColombiaTarget(unlockTimestamp) {
  if (Number.isNaN(unlockTimestamp)) {
    return '12 de diciembre de 2026 · 12:00 PM (COT)';
  }
  try {
    const formattedDate = new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(unlockTimestamp));
    const formattedTime = new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(unlockTimestamp));
    return `${formattedDate} · ${formattedTime} (COT)`;
  } catch {
    return '12 de diciembre de 2026 · 12:00 PM (COT)';
  }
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
        'Tu navegador no habilitó Web Crypto API (crypto.subtle) en este origen. Abre la Bóveda mediante HTTPS (GitHub Pages) o localhost.',
    }),
  ]);
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

async function loadInitialData() {
  const [genesisResult, galleryResult] = await Promise.allSettled([
    fetchJson(GENESIS_URL),
    fetchJson(GALLERY_URL),
  ]);

  if (genesisResult.status === 'fulfilled') {
    state.genesisData = genesisResult.value;
  } else {
    state.genesisData = null;
  }

  if (galleryResult.status === 'fulfilled' && galleryResult.value) {
    state.galleryData = galleryResult.value;
  } else {
    state.galleryData = {
      status: 'pending',
      galleryUrl: null,
      pendingMessage: DEFAULT_PENDING_GALLERY_MSG,
    };
  }
}

async function unlockWithManualToken(genesisData, rawInput) {
  const token = normalizeManualToken(rawInput);
  if (!token) {
    throw new Error('EMPTY_TOKEN');
  }

  const manualEntries = Array.isArray(genesisData?.manualUnlock)
    ? genesisData.manualUnlock
    : [];
  if (manualEntries.length === 0) {
    throw new Error('NO_MANUAL_ENTRIES');
  }

  const digest = await sha256Hex(`${genesisData.lookupPepper}:${token}`);
  const tokenId32 = digest.slice(0, 32);

  const entry = manualEntries.find((item) => {
    const id = String(item?.tokenId || '').trim().toLowerCase();
    return id === tokenId32 || id === digest;
  });

  if (!entry) {
    throw new Error('TOKEN_NOT_FOUND');
  }

  const plaintext = await decryptWithPassword({
    password: token,
    saltB64: entry.saltB64 ?? entry.salt,
    ivB64: entry.ivB64 ?? entry.iv,
    ctB64: entry.ctB64 ?? entry.ct,
    iterations: Number(entry.iterations ?? genesisData.iterations ?? 250000),
  });

  const parsed = JSON.parse(plaintext);
  const vaultKeyB64Url = parsed.vaultKeyB64Url ?? parsed.keyB64Url ?? '';
  const h16 = String(parsed.h16 || '').trim().toLowerCase();

  if (!vaultKeyB64Url) {
    throw new Error('INVALID_UNLOCK_PAYLOAD');
  }

  return { h16, vaultKeyB64Url };
}

async function decryptSingleFounder(genesisData, h16, vaultKeyB64Url) {
  if (!h16 || !vaultKeyB64Url) return null;
  const founders = Array.isArray(genesisData?.founders) ? genesisData.founders : [];
  const normalizedTarget = String(h16).trim().toLowerCase();

  const match = founders.find(
    (item) => String(item?.h16 || '').trim().toLowerCase() === normalizedTarget
  );

  if (!match) return null;

  const plaintext = await decryptWithRawKey({
    keyB64Url: vaultKeyB64Url,
    ivB64: match.ivB64 ?? match.iv,
    ctB64: match.ctB64 ?? match.ct,
  });

  return JSON.parse(plaintext);
}

async function decryptMenuPayload(genesisData, vaultKeyB64Url) {
  if (!genesisData?.menu || !vaultKeyB64Url) {
    throw new Error('MISSING_MENU_OR_KEY');
  }
  const plaintext = await decryptWithRawKey({
    keyB64Url: vaultKeyB64Url,
    ivB64: genesisData.menu.ivB64 ?? genesisData.menu.iv,
    ctB64: genesisData.menu.ctB64 ?? genesisData.menu.ct,
  });
  return JSON.parse(plaintext);
}

function buildManualTokenForm({
  eyebrow,
  heading,
  lead,
  buttonLabel,
  errorMessage = '',
  prefill = '',
  onSubmitToken,
}) {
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
    id: 'genesis-token-input',
    className: 'field__input',
    type: 'text',
    name: 'manualToken',
    value: prefill,
    placeholder: 'Hash SHA-256 (12 o 64 caracteres) o palabra clave',
    autocapitalize: 'none',
    autocomplete: 'off',
    autocorrect: 'off',
    spellcheck: false,
    disabled: !cryptoReady,
  });

  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn--primary',
    textContent: buttonLabel,
    disabled: !cryptoReady,
  });

  const formEl = el(
    'form',
    {
      className: 'access-form',
      noValidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        onSubmitToken(inputEl.value, submitBtn);
      },
    },
    [
      el('div', { className: 'field' }, [
        el('label', {
          className: 'field__label',
          htmlFor: 'genesis-token-input',
          textContent: 'Hash SHA-256 o Palabra Clave',
        }),
        inputEl,
        el('p', {
          className: 'field__hint',
          textContent:
            'Ingresa tu Hash SHA-256 completo, los primeros 12 caracteres impresos en tu tarjeta, o la palabra clave de acceso.',
        }),
      ]),
      feedbackEl,
      submitBtn,
    ]
  );

  return el('article', { className: 'panel panel--accent' }, [
    el('p', { className: 'panel__eyebrow', textContent: eyebrow }),
    el('h2', { className: 'panel__heading', textContent: heading }),
    el('p', { className: 'panel__lead', textContent: lead }),
    formEl,
  ]);
}

function buildVerifiedSealCard(founder, genesisData) {
  const totalSeats = founder?.totalSeats ?? genesisData?.totalSeats;
  const seatLabel = formatSeatNumber(founder?.seatNumber, totalSeats);
  const hashShort = deriveShortHash(founder);
  const guestName = founder?.guestName || 'Miembro Fundador';

  return el('article', { className: 'seal-card reveal-enter' }, [
    el('div', { className: 'guest-header' }, [
      el('span', { className: 'badge', textContent: 'CREDENCIAL AUTÉNTICA' }),
    ]),
    el('p', {
      className: 'seal-card__line',
      textContent: `Credencial Génesis verificada · ${seatLabel} · ${guestName} · Hash ${hashShort}`,
    }),
    el('p', {
      className: 'field__hint',
      textContent:
        'Tu firma criptográfica corresponde al registro oficial de la Edición 00. El expediente completo del menú permanecerá sellado hasta la hora de desclasificación.',
    }),
  ]);
}

function buildVerifiedGeneralSealCard() {
  return el('article', { className: 'seal-card reveal-enter' }, [
    el('div', { className: 'guest-header' }, [
      el('span', { className: 'badge', textContent: 'PALABRA CLAVE VERIFICADA' }),
    ]),
    el('p', {
      className: 'seal-card__line',
      textContent: 'Acceso general verificado · Edición 00 (Génesis)',
    }),
    el('p', {
      className: 'field__hint',
      textContent:
        'El expediente del Menú Ver. 1.0.3 permanece sellado hasta el 12 de diciembre a las 12:00 horas. Para verificar tu silla y firma individual antes de la apertura, escanea el código QR de tu tarjeta física o ingresa tu Hash SHA-256.',
    }),
  ]);
}

async function renderLockedView({ verificationError = '' } = {}) {
  clearCountdownTimer();
  const { genesisData } = state;
  const unlockTimestamp = Date.parse(genesisData.unlockAt);
  const cryptoReady = isWebCryptoAvailable();

  // If QR already provided ?h=...#k=..., verify ONLY that single founder (never menu!)
  if (
    cryptoReady &&
    !state.verifiedFounder &&
    state.activeH16 &&
    state.vaultKeyB64Url
  ) {
    try {
      const founder = await decryptSingleFounder(
        genesisData,
        state.activeH16,
        state.vaultKeyB64Url
      );
      if (founder) {
        state.verifiedFounder = founder;
      } else {
        verificationError =
          verificationError ||
          'El identificador de la credencial no coincide con los registros de la Bóveda.';
      }
    } catch {
      verificationError =
        verificationError ||
        'No fue posible validar automáticamente el enlace QR. Puedes verificar tu credencial manualmente abajo.';
    }
  }

  const daysEl = el('span', { className: 'countdown-cell__num', textContent: '00' });
  const hoursEl = el('span', { className: 'countdown-cell__num', textContent: '00' });
  const minsEl = el('span', { className: 'countdown-cell__num', textContent: '00' });
  const secsEl = el('span', { className: 'countdown-cell__num', textContent: '00' });

  function updateCountdown() {
    if (Number.isNaN(unlockTimestamp)) return;
    const diffMs = unlockTimestamp - Date.now();
    if (diffMs <= 0) {
      clearCountdownTimer();
      renderStage();
      return;
    }
    const totalSeconds = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    daysEl.textContent = String(days).padStart(2, '0');
    hoursEl.textContent = String(hours).padStart(2, '0');
    minsEl.textContent = String(minutes).padStart(2, '0');
    secsEl.textContent = String(seconds).padStart(2, '0');
  }

  updateCountdown();
  if (!Number.isNaN(unlockTimestamp) && unlockTimestamp > Date.now()) {
    state.countdownTimerId = setInterval(updateCountdown, 1000);
  }

  const custodyCard = el('article', { className: 'panel panel--accent' }, [
    el('p', {
      className: 'panel__eyebrow',
      textContent: 'EXPEDIENTE BAJO CUSTODIA · BÓVEDA DE FUNDADORES',
    }),
    el('h2', {
      className: 'panel__heading',
      textContent: 'Archivo Cifrado hasta la Desclasificación',
    }),
    el('p', {
      className: 'panel__lead',
      textContent: LOCKED_MENU_NOTICE,
    }),
    el('div', { className: 'countdown-grid', 'aria-label': 'Cuenta regresiva' }, [
      el('div', { className: 'countdown-cell' }, [
        daysEl,
        el('span', { className: 'countdown-cell__unit', textContent: 'DÍAS' }),
      ]),
      el('div', { className: 'countdown-cell' }, [
        hoursEl,
        el('span', { className: 'countdown-cell__unit', textContent: 'HORAS' }),
      ]),
      el('div', { className: 'countdown-cell' }, [
        minsEl,
        el('span', { className: 'countdown-cell__unit', textContent: 'MINUTOS' }),
      ]),
      el('div', { className: 'countdown-cell' }, [
        secsEl,
        el('span', { className: 'countdown-cell__unit', textContent: 'SEGUNDOS' }),
      ]),
    ]),
    el('p', {
      className: 'countdown-target',
      textContent: `Apertura automática: ${formatColombiaTarget(unlockTimestamp)}`,
    }),
  ]);

  let verificationSection;
  if (state.verifiedFounder) {
    verificationSection = el('div', { className: 'stack stack--tight' }, [
      buildVerifiedSealCard(state.verifiedFounder, genesisData),
      el('button', {
        type: 'button',
        className: 'btn btn--ghost',
        textContent: 'Verificar otra credencial',
        onClick: () => {
          state.verifiedFounder = null;
          state.verifiedGeneral = false;
          state.activeH16 = '';
          renderLockedView();
        },
      }),
    ]);
  } else if (state.verifiedGeneral) {
    verificationSection = el('div', { className: 'stack stack--tight' }, [
      buildVerifiedGeneralSealCard(),
      el('button', {
        type: 'button',
        className: 'btn btn--ghost',
        textContent: 'Verificar credencial individual con Hash SHA-256',
        onClick: () => {
          state.verifiedGeneral = false;
          renderLockedView();
        },
      }),
    ]);
  } else {
    verificationSection = buildManualTokenForm({
      eyebrow: 'VERIFICACIÓN DE CREDENCIAL',
      heading: 'Validar Miembro Fundador',
      lead: 'Mientras el menú permanece sellado, puedes confirmar la autenticidad de tu Credencial Génesis y consultar tu número de silla.',
      buttonLabel: 'VERIFICAR CREDENCIAL',
      errorMessage: verificationError,
      onSubmitToken: async (rawToken, submitBtn) => {
        if (state.isBusy) return;
        state.isBusy = true;
        submitBtn.disabled = true;
        submitBtn.textContent = 'VERIFICANDO...';

        try {
          const { h16, vaultKeyB64Url } = await unlockWithManualToken(
            genesisData,
            rawToken
          );
          if (h16) {
            const founder = await decryptSingleFounder(
              genesisData,
              h16,
              vaultKeyB64Url
            );
            if (!founder) {
              throw new Error('FOUNDER_NOT_FOUND');
            }
            state.activeH16 = h16;
            state.vaultKeyB64Url = vaultKeyB64Url;
            state.verifiedFounder = founder;
            state.verifiedGeneral = false;
          } else {
            state.activeH16 = '';
            state.vaultKeyB64Url = vaultKeyB64Url;
            state.verifiedFounder = null;
            state.verifiedGeneral = true;
          }
          renderLockedView();
        } catch (err) {
          let msg =
            'No reconocimos ese hash o palabra clave. Revisa tu Hash SHA-256 (12 o 64 caracteres) impreso en tu tarjeta o la palabra clave de acceso.';
          if (err?.message === 'EMPTY_TOKEN') {
            msg = 'Ingresa tu Hash SHA-256 o la palabra clave de acceso para verificar.';
          }
          renderLockedView({ verificationError: msg });
        } finally {
          state.isBusy = false;
        }
      },
    });
  }

  stageEl.replaceChildren(
    el('div', { className: 'stack' }, [
      !cryptoReady ? buildCryptoWarningBanner() : null,
      custodyCard,
      verificationSection,
    ])
  );
}

function buildFounderWelcomeSection(founder, menuData, genesisData) {
  const totalSeats = founder?.totalSeats ?? genesisData?.totalSeats;

  if (founder) {
    const seatBadgeText = formatSeatNumber(founder.seatNumber, totalSeats);
    const hashFull = getFullHash(founder);
    const hashShort = deriveShortHash(founder);

    const copyBtn = el('button', {
      type: 'button',
      className: 'btn btn--outline btn--compact',
      textContent: 'Copiar SHA-256',
      onClick: async () => {
        if (!hashFull) return;
        try {
          await navigator.clipboard.writeText(hashFull);
          copyBtn.textContent = 'Copiado';
          setTimeout(() => {
            copyBtn.textContent = 'Copiar SHA-256';
          }, 1800);
        } catch {
          copyBtn.textContent = 'Usa selección manual';
        }
      },
    });

    const welcomeText = founder.welcomeIntro ?? menuData?.welcomeIntro;
    const quoteText = founder.cardThankYou ?? menuData?.cardThankYou;

    return el('section', { className: 'panel panel--accent reveal-enter' }, [
      el('div', { className: 'guest-header' }, [
        el('span', { className: 'badge', textContent: seatBadgeText }),
        el('h2', {
          className: 'guest-header__name',
          textContent: `Bienvenido, ${founder.guestName || 'Miembro Fundador'}`,
        }),
      ]),
      welcomeText
        ? el('p', {
            className: 'panel__lead',
            textContent: welcomeText,
          })
        : null,
      quoteText
        ? el('blockquote', {
            className: 'editorial-quote',
            textContent: quoteText,
          })
        : null,
      hashFull
        ? el('div', { className: 'hash-box' }, [
            el('div', { className: 'hash-box__head' }, [
              el('span', {
                className: 'hash-box__label',
                textContent: `FIRMA CRIPTOGRÁFICA · ${hashShort}`,
              }),
              copyBtn,
            ]),
            el('p', {
              className: 'hash-box__value',
              textContent: hashFull,
            }),
          ])
        : null,
    ]);
  }

  const generalWelcome =
    menuData?.generalWelcome ??
    menuData?.welcomeIntro ??
    `Gracias por confiar en esta primera mesa a ciegas de ${totalSeats || 'nuestros'} comensales fundadores. Este archivo preserva la memoria técnica y sensorial de la Edición 00 (Génesis).`;

  return el('section', { className: 'panel panel--accent reveal-enter' }, [
    el('div', { className: 'guest-header' }, [
      el('span', {
        className: 'badge',
        textContent: `MIEMBRO FUNDADOR · EDICIÓN 00 (${totalSeats || '--'} SILLAS)`,
      }),
      el('h2', {
        className: 'guest-header__name',
        textContent: 'Bienvenido a la Bóveda Génesis',
      }),
    ]),
    el('p', {
      className: 'panel__lead',
      textContent: generalWelcome,
    }),
  ]);
}

function buildRevealSpheresBlock(revealItems, revealTitle) {
  const cards = revealItems.map((item) => {
    const swatchEl = el('div', { className: 'sphere-swatch', 'aria-hidden': 'true' });
    applySwatchBackground(swatchEl, item.swatch ?? item.colorHex ?? item.color);

    const labelText =
      item.color ?? item.label ?? item.colorName ?? item.name ?? item.title ?? 'Elemento';
    const tasteText =
      item.taste ?? item.cardinalTaste ?? item.gusto ?? item.flavor ?? '';
    const ingredientsRaw =
      item.ingredients ?? item.description ?? item.detail ?? item.notes ?? '';
    const ingredientsText = Array.isArray(ingredientsRaw)
      ? ingredientsRaw.join(', ')
      : String(ingredientsRaw);
    const noteText = item.note ? String(item.note).trim() : '';

    return el('div', { className: 'sphere-item' }, [
      swatchEl,
      el('div', { className: 'sphere-item__body' }, [
        el('div', { className: 'sphere-item__head' }, [
          el('span', { className: 'sphere-item__label', textContent: labelText }),
          tasteText
            ? el('span', {
                className: 'sphere-item__taste',
                textContent: tasteText,
              })
            : null,
        ]),
        ingredientsText
          ? el('p', {
              className: 'sphere-item__ingredients',
              textContent: ingredientsText,
            })
          : null,
        noteText
          ? el('p', {
              className: 'field__hint',
              textContent: noteText,
            })
          : null,
      ]),
    ]);
  });

  return el('div', { className: 'spheres-block' }, [
    el('p', {
      className: 'spheres-block__title',
      textContent: revealTitle || 'MATRIZ SENSORIAL REVELADA',
    }),
    el('div', { className: 'spheres-grid' }, cards),
  ]);
}

function formatCourseNumber(rawNumber, index) {
  if (rawNumber === undefined || rawNumber === null || rawNumber === '') {
    return `TIEMPO ${String(index + 1).padStart(2, '0')}`;
  }
  const str = String(rawNumber).trim();
  if (/^\d+$/.test(str)) {
    return `TIEMPO ${str.padStart(2, '0')}`;
  }
  return str.toUpperCase();
}

function buildDeclassifiedMenuSection(menuData) {
  const courses = Array.isArray(menuData?.courses)
    ? menuData.courses
    : Array.isArray(menuData?.tiempos)
      ? menuData.tiempos
      : Array.isArray(menuData?.items)
        ? menuData.items
        : Array.isArray(menuData)
          ? menuData
          : [];

  const headerBlock = el('div', { className: 'section-head' }, [
    el('p', {
      className: 'section-head__kicker',
      textContent: 'EL EXPEDIENTE DESCLASIFICADO · MENÚ VER. 1.0.3',
    }),
    el('h2', {
      className: 'section-head__title',
      textContent: menuData?.title || 'Anatomía de Seis Tiempos',
    }),
    menuData?.expedienteIntro
      ? el('p', {
          className: 'section-head__intro',
          textContent: menuData.expedienteIntro,
        })
      : null,
  ]);

  const courseCards = courses.map((course, idx) => {
    const specs = [];
    if (course.technique) {
      specs.push(
        el('div', { className: 'course-spec' }, [
          el('p', { className: 'course-spec__label', textContent: 'Técnica Aplicada' }),
          el('p', { className: 'course-spec__text', textContent: course.technique }),
        ])
      );
    }
    if (course.scienceNote) {
      specs.push(
        el('div', { className: 'course-spec' }, [
          el('p', { className: 'course-spec__label', textContent: 'Nota Gastrofísica' }),
          el('p', { className: 'course-spec__text', textContent: course.scienceNote }),
        ])
      );
    }

    const revealItems = Array.isArray(course.revealItems)
      ? course.revealItems
      : [];

    return el('article', { className: 'course-card reveal-enter' }, [
      el('div', { className: 'course-card__top' }, [
        el('span', {
          className: 'course-card__num',
          textContent: formatCourseNumber(course.number, idx),
        }),
        course.category
          ? el('span', {
              className: 'course-card__cat',
              textContent: course.category,
            })
          : null,
      ]),
      el('h3', {
        className: 'course-card__title',
        textContent: course.title || '',
      }),
      course.tagline
        ? el('p', {
            className: 'course-card__tagline',
            textContent: course.tagline,
          })
        : null,
      course.narrative
        ? el('p', {
            className: 'course-card__narrative',
            textContent: course.narrative,
          })
        : null,
      specs.length > 0 ? el('div', { className: 'course-specs' }, specs) : null,
      revealItems.length > 0
        ? buildRevealSpheresBlock(revealItems, course.revealTitle)
        : null,
    ]);
  });

  return el('section', { className: 'stack' }, [
    headerBlock,
    el('div', { className: 'courses-list' }, courseCards),
  ]);
}

function buildGallerySection(galleryData) {
  const status = String(galleryData?.status || 'pending').toLowerCase();
  const safeGalleryUrl = sanitizeExternalUrl(galleryData?.galleryUrl);
  const isReady = status === 'ready' && Boolean(safeGalleryUrl);

  const badgeText = isReady ? 'ARCHIVO DISPONIBLE' : 'EN PROCESAMIENTO';
  const headingText = 'Galería de la Velada';
  const messageText = isReady
    ? galleryData?.readyMessage ||
      'La colección visual oficial de la Edición 00 ya está disponible para los Miembros Fundadores.'
    : galleryData?.pendingMessage || DEFAULT_PENDING_GALLERY_MSG;

  return el('section', { className: 'panel reveal-enter' }, [
    el('div', { className: 'stack stack--tight' }, [
      el('div', { className: 'course-card__top' }, [
        el('p', {
          className: 'panel__eyebrow',
          textContent: 'REGISTRO VISUAL',
        }),
        el('span', {
          className: isReady ? 'badge' : 'badge badge--subtle',
          textContent: badgeText,
        }),
      ]),
      el('h2', { className: 'panel__heading', textContent: headingText }),
      el('p', { className: 'panel__lead', textContent: messageText }),
      isReady
        ? el('a', {
            className: 'btn btn--primary',
            href: safeGalleryUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            textContent:
              galleryData?.ctaLabel ||
              galleryData?.buttonLabel ||
              'Abrir Galería de la Velada',
          })
        : null,
    ]),
  ]);
}

function buildPrivilegeSection(menuData, founderData, genesisData) {
  const privilege =
    menuData?.founderPrivilege ??
    founderData?.founderPrivilege ??
    genesisData?.founderPrivilege;

  if (!privilege) return null;

  const details = Array.isArray(privilege.details)
    ? privilege.details
    : privilege.details
      ? [String(privilege.details)]
      : [];

  return el('section', { className: 'panel panel--accent reveal-enter' }, [
    privilege.badge
      ? el('div', { className: 'guest-header' }, [
          el('span', { className: 'badge', textContent: privilege.badge }),
        ])
      : null,
    el('p', {
      className: 'panel__eyebrow',
      textContent: 'PRIVILEGIO DE MIEMBRO FUNDADOR · EDICIÓN 01',
    }),
    el('h2', {
      className: 'panel__heading',
      textContent: privilege.title || 'Acceso Prioritario Edición 01',
    }),
    privilege.summary
      ? el('p', {
          className: 'panel__lead',
          textContent: privilege.summary,
        })
      : null,
    details.length > 0
      ? el(
          'ul',
          { className: 'privilege-list' },
          details.map((detail) =>
            el('li', {
              className: 'privilege-list__item',
              textContent: detail,
            })
          )
        )
      : null,
  ]);
}

async function renderUnlockedView({ unlockError = '' } = {}) {
  clearCountdownTimer();
  const { genesisData, galleryData } = state;
  const cryptoReady = isWebCryptoAvailable();

  if (!cryptoReady) {
    stageEl.replaceChildren(el('div', { className: 'stack' }, [buildCryptoWarningBanner()]));
    return;
  }

  if (!state.vaultKeyB64Url) {
    const unlockFormCard = buildManualTokenForm({
      eyebrow: 'BÓVEDA DESCLASIFICADA · EDICIÓN 00',
      heading: 'Abrir Bóveda de Fundadores',
      lead: 'El expediente completo está listo para los Miembros Fundadores. Ingresa tu Hash SHA-256 completo, los primeros 12 caracteres impresos en tu tarjeta, o la palabra clave de acceso.',
      buttonLabel: 'DESBLOQUEAR BÓVEDA',
      errorMessage: unlockError,
      onSubmitToken: async (rawToken, submitBtn) => {
        if (state.isBusy) return;
        state.isBusy = true;
        submitBtn.disabled = true;
        submitBtn.textContent = 'ABRIENDO BÓVEDA...';

        try {
          const { h16, vaultKeyB64Url } = await unlockWithManualToken(
            genesisData,
            rawToken
          );
          state.activeH16 = h16 || state.activeH16;
          state.vaultKeyB64Url = vaultKeyB64Url;
          await renderUnlockedView();
        } catch (err) {
          let msg =
            'No pudimos verificar ese hash o palabra clave. Revisa el Hash SHA-256 impreso en tu tarjeta o la palabra clave de acceso.';
          if (err?.message === 'EMPTY_TOKEN') {
            msg = 'Ingresa tu Hash SHA-256 o palabra clave de acceso para abrir la bóveda.';
          }
          await renderUnlockedView({ unlockError: msg });
        } finally {
          state.isBusy = false;
        }
      },
    });

    stageEl.replaceChildren(el('div', { className: 'stack' }, [unlockFormCard]));
    return;
  }

  try {
    const [menuData, founderData] = await Promise.all([
      decryptMenuPayload(genesisData, state.vaultKeyB64Url),
      state.activeH16
        ? decryptSingleFounder(genesisData, state.activeH16, state.vaultKeyB64Url).catch(
            () => null
          )
        : Promise.resolve(null),
    ]);

    const sections = [
      buildFounderWelcomeSection(founderData, menuData, genesisData),
      buildDeclassifiedMenuSection(menuData),
      buildGallerySection(galleryData),
      buildPrivilegeSection(menuData, founderData, genesisData),
    ].filter(Boolean);

    stageEl.replaceChildren(el('div', { className: 'stack' }, sections));
  } catch {
    state.vaultKeyB64Url = '';
    await renderUnlockedView({
      unlockError:
        'La llave en el enlace no pudo descifrar el expediente. Ingresa manualmente tu Hash SHA-256 o la palabra clave de acceso.',
    });
  }
}

async function renderStage() {
  if (!state.genesisData) {
    stageEl.replaceChildren(
      el('div', { className: 'notice notice--error', role: 'alert' }, [
        el('p', {
          className: 'notice__title',
          textContent: 'Bóveda No Disponible',
        }),
        el('p', {
          className: 'notice__body',
          textContent:
            'No fue posible cargar el archivo cifrado de la Bóveda de Fundadores. Verifica tu conexión e intenta recargar la página.',
        }),
      ])
    );
    return;
  }

  const isUnlocked = computeIsUnlocked(state.genesisData);
  if (isUnlocked) {
    await renderUnlockedView();
  } else {
    await renderLockedView();
  }
}

async function bootstrap() {
  stageEl.replaceChildren(
    el('article', { className: 'panel panel--subtle' }, [
      el('p', {
        className: 'panel__eyebrow',
        textContent: 'INICIALIZANDO BÓVEDA',
      }),
      el('p', {
        className: 'panel__lead',
        textContent: 'Verificando estado criptográfico del expediente...',
      }),
    ])
  );

  await loadInitialData();
  await renderStage();
}

bootstrap();
