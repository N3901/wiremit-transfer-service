const DEMO_CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const MIN_AMOUNT_CENTS = 1_000;
const MAX_AMOUNT_CENTS = 100_000;
const MIN_FEE_CENTS = 200;
const FEE_RATE_BPS = 300;

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
}

function usd(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

async function api(path, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  let body = null;
  try {
    body = await response.json();
  } catch {
    // The error path below handles a non-JSON response.
  }

  if (!response.ok) {
    const message = body?.error?.message ?? `Request failed (${response.status}).`;
    const error = new Error(message);
    error.status = response.status;
    error.body = body;
    throw error;
  }

  return body;
}

function parseAmount(value) {
  const trimmed = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const [whole, fraction = ''] = trimmed.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Mirrors the server's integer-cent fee rule for the preview. */
function previewFeeCents(amountCents) {
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return 0;
  }

  const rounded = Math.floor((amountCents * FEE_RATE_BPS + 5_000) / 10_000);
  return Math.max(rounded, MIN_FEE_CENTS);
}

function updateSummary() {
  const amountCents = parseAmount($('amount').value);
  const feeCents = amountCents === null ? 0 : previewFeeCents(amountCents);

  $('fee').textContent = usd(feeCents);
  $('total').textContent = usd((amountCents ?? 0) + feeCents);
}

function setMessage(text, kind = '') {
  const message = $('message');
  message.textContent = text;
  message.className = kind ? `message ${kind}` : 'message';
}

let walletBalanceCents = 0;

async function loadCustomer() {
  const { data } = await api(`/api/customers/${DEMO_CUSTOMER_ID}`);

  walletBalanceCents = data.wallet.balanceCents;
  $('customer-name').textContent = `${data.name} · ${data.email}`;
  $('balance').textContent = `${usd(walletBalanceCents)} available`;
}

async function loadRecipients() {
  const { data } = await api(`/api/recipients?customerId=${DEMO_CUSTOMER_ID}`);
  const select = $('recipient');

  if (data.length === 0) {
    select.innerHTML = '<option value="">No saved recipients</option>';
    return;
  }

  select.innerHTML = data
    .map(
      (recipient) =>
        `<option value="${escapeHtml(recipient.id)}">${escapeHtml(recipient.name)} · ${escapeHtml(
          recipient.bankName,
        )} · ${escapeHtml(recipient.accountNumberMasked)}</option>`,
    )
    .join('');
}

function renderTransfers(transfers) {
  const container = $('transfers');

  if (transfers.length === 0) {
    container.innerHTML = '<p class="empty">No transfers yet. Send your first one.</p>';
    return;
  }

  container.innerHTML = transfers
    .map(
      (transfer) => `
        <article class="transfer">
          <div class="transfer-main">
            <strong>${escapeHtml(transfer.recipient?.name ?? 'Recipient')}</strong>
            <span class="muted">${escapeHtml(new Date(transfer.createdAt).toLocaleString())}</span>
          </div>
          <div class="transfer-amount">
            <strong>${usd(transfer.amountCents)}</strong>
            <span class="muted">fee ${usd(transfer.feeCents)} · total ${usd(transfer.totalCents)}</span>
          </div>
          <div class="transfer-ref">
            <span class="status">${escapeHtml(transfer.status)}</span>
            <span class="transfer-actions">
              <code>${escapeHtml(transfer.reference)}</code>
              ${
                transfer.status === 'PENDING'
                  ? `<button class="cancel" type="button" data-cancel="${escapeHtml(
                      transfer.id,
                    )}">Cancel</button>`
                  : ''
              }
            </span>
          </div>
        </article>`,
    )
    .join('');
}

async function loadTransfers() {
  const { data } = await api(`/api/customers/${DEMO_CUSTOMER_ID}/transfers`);

  // The demo wallet is decorative: show what is left after transfers that
  // still hold money (PENDING or PAID). Cancelled/failed ones are released.
  const committed = data
    .filter((transfer) => transfer.status === 'PENDING' || transfer.status === 'PAID')
    .reduce((sum, transfer) => sum + transfer.totalCents, 0);

  $('balance').textContent = `${usd(Math.max(0, walletBalanceCents - committed))} available`;
  renderTransfers(data.slice(0, 10));
}

async function refreshAll() {
  await loadCustomer();
  await Promise.all([loadRecipients(), loadTransfers()]);
}

$('amount').addEventListener('input', updateSummary);
$('refresh').addEventListener('click', () => {
  refreshAll().catch((error) => setMessage(error.message, 'error'));
});

// Cancel a PENDING transfer from the list. The server enforces the rule:
// anything that is no longer PENDING returns 409.
$('transfers').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-cancel]');
  if (!button) {
    return;
  }

  const id = button.getAttribute('data-cancel');
  button.disabled = true;
  button.textContent = 'Cancelling…';

  try {
    await api(`/api/transfers/${id}/cancel`, { method: 'PATCH' });
    setMessage('Transfer cancelled.', 'success');
    await refreshAll();
  } catch (error) {
    setMessage(error.message, 'error');
    button.disabled = false;
    button.textContent = 'Cancel';
  }
});

$('transfer-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  setMessage('');

  const amount = $('amount').value.trim();
  const recipientId = $('recipient').value;
  const amountCents = parseAmount(amount);

  if (!recipientId) {
    setMessage('Add a saved recipient before sending.', 'error');
    return;
  }

  if (amountCents === null) {
    setMessage('Enter a USD amount with at most 2 decimal places.', 'error');
    return;
  }

  if (amountCents < MIN_AMOUNT_CENTS || amountCents > MAX_AMOUNT_CENTS) {
    setMessage('Amount must be between $10.00 and $1,000.00.', 'error');
    return;
  }

  const button = $('submit');
  button.disabled = true;
  button.textContent = 'Sending…';

  try {
    const { data } = await api('/api/transfers', {
      method: 'POST',
      body: JSON.stringify({
        customerId: DEMO_CUSTOMER_ID,
        recipientId,
        amount,
        idempotencyKey: crypto.randomUUID(),
      }),
    });

    setMessage(
      `Transfer ${data.reference} created with status ${data.status}: ${usd(
        data.amountCents,
      )} to ${data.recipient?.name ?? 'recipient'} — fee ${usd(data.feeCents)}, total ${usd(
        data.totalCents,
      )}.`,
      'success',
    );

    $('amount').value = '';
    updateSummary();
    await refreshAll();
  } catch (error) {
    setMessage(error.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Send transfer';
  }
});

updateSummary();
refreshAll().catch((error) => {
  setMessage(
    `${error.message} Make sure the API has been migrated and seeded (docker compose up).`,
    'error',
  );
});
