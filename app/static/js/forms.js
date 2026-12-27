(function () {
  const categories = ['success', 'danger', 'warning', 'info'];

  function formatMoney(value) {
    const number = Number(value) || 0;
    return 'Rs. ' + number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function localDateTime() {
    const now = new Date();
    const pad = function (value) { return String(value).padStart(2, '0'); };
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) +
      'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
  }

  window.uiSetDefaultDateTime = function (name) {
    const input = document.querySelector('[name="' + name + '"]');
    if (input && !input.value) input.value = localDateTime();
  };

  window.uiInitCustomerSearch = function (selector) {
    const select = document.querySelector(selector);
    if (!select) return null;
    if (!window.TomSelect) return null;
    return new window.TomSelect(select, {
      create: false,
      maxItems: 1,
      allowEmptyOption: true,
      placeholder: select.dataset.placeholder || 'Search customers',
    });
  };

  window.uiAddCustomerOption = function (instance, select, id, name) {
    const value = String(id);
    const exists = Array.from(select.options).some(function (option) { return option.value === value; });
    if (!exists) select.add(new Option(name, value, true, true));
    if (instance && typeof instance.addOption === 'function') {
      instance.addOption({ value: value, text: name });
      instance.setValue(value);
    } else {
      select.value = value;
    }
  };

  window.uiInitLineItems = function (options) {
    const root = document.querySelector(options.root || '[data-line-items]');
    const tbody = root && root.querySelector('tbody');
    const template = document.getElementById(options.templateId || 'itemRowTemplate');
    const addButton = document.querySelector(options.addButton || '[data-add-row]');
    const totalTarget = document.querySelector(options.totalTarget || '[data-line-total]');
    const discount = document.querySelector(options.discountInput || '[name="discount"]');
    if (!root || !tbody || !template || !addButton || !totalTarget) return;

    function rowTotal(row) {
      const select = row.querySelector('select[name="item_id"]');
      const quantity = row.querySelector('input[name="quantity"]');
      const option = select && select.selectedOptions[0];
      const price = option ? Number(option.getAttribute(options.priceKey || 'data-price') || 0) : 0;
      const count = quantity ? Number(quantity.value || 0) : 0;
      return price * count;
    }

    function update() {
      let total = 0;
      Array.prototype.forEach.call(tbody.querySelectorAll('tr'), function (row) {
        total += rowTotal(row);
      });
      if (discount) total -= Number(discount.value || 0);
      if (total < 0) total = 0;
      totalTarget.textContent = formatMoney(total);
    }

    root.addEventListener('change', update);
    root.addEventListener('input', update);
    addButton.addEventListener('click', function () {
      const row = template.content.firstElementChild.cloneNode(true);
      tbody.append(row);
      update();
      const select = row.querySelector('select');
      if (select) select.focus();
    });
    tbody.addEventListener('click', function (event) {
      const button = event.target.closest('[data-remove-row]');
      if (!button) return;
      const row = button.closest('tr');
      const rows = tbody.querySelectorAll('tr');
      if (rows.length > 1) {
        row.remove();
      } else {
        const quantity = row.querySelector('input[name="quantity"]');
        const select = row.querySelector('select');
        if (quantity) quantity.value = '';
        if (select) select.selectedIndex = 0;
      }
      update();
    });
    update();
  };

  window.uiInitNewCustomerModals = function () {
    Array.prototype.forEach.call(document.querySelectorAll('[data-customer-form]'), function (form) {
      const select = document.querySelector(form.dataset.customerSelect || '#customerSelect');
      const modalElement = form.closest('[data-customer-modal]');
      const modal = modalElement && window.bootstrap
        ? window.bootstrap.Modal.getOrCreateInstance(modalElement)
        : null;
      const submit = form.querySelector('[data-customer-submit]');
      const fields = {};
      Array.prototype.forEach.call(form.querySelectorAll('[data-customer-field]'), function (input) {
        fields[input.dataset.customerField] = {
          input: input,
          error: form.querySelector('[data-customer-error="' + input.dataset.customerField + '"]'),
        };
      });

      function clearErrors() {
        Object.keys(fields).forEach(function (key) {
          fields[key].input.classList.remove('is-invalid');
          if (fields[key].error) fields[key].error.textContent = '';
        });
      }

      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearErrors();
        if (submit) submit.disabled = true;
        try {
          const payload = {};
          Object.keys(fields).forEach(function (key) { payload[key] = fields[key].input.value; });
          const response = await fetch(form.dataset.customerUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await response.json();
          if (!response.ok) {
            const errors = data.errors || {};
            Object.keys(errors).forEach(function (key) {
              if (fields[key]) {
                fields[key].input.classList.add('is-invalid');
                if (fields[key].error) fields[key].error.textContent = errors[key];
              } else {
                window.uiToast(errors[key], 'danger');
              }
            });
            if (!Object.keys(errors).length) window.uiToast('Could not create customer.', 'danger');
            return;
          }
          window.uiAddCustomerOption(select && select.tomselect, select, data.id, data.display_name || data.name);
          (data.warnings && data.warnings.duplicate || []).forEach(function (dup) {
            window.uiToast(
              'Possible duplicate: ' + dup.display_name + ' (' + (dup.reasons || []).join(', ') + ')' +
              (dup.url ? ' :: ' + dup.url : ''),
              'warning'
            );
          });
          if (data.warnings && data.warnings.phone) window.uiToast(data.warnings.phone, 'warning');
          if (data.warnings && data.warnings.whatsapp) window.uiToast(data.warnings.whatsapp, 'warning');
          form.reset();
          if (modal) modal.hide();
          window.uiToast('Customer added.', 'success');
        } catch (error) {
          window.uiToast('Could not create customer.', 'danger');
        } finally {
          if (submit) submit.disabled = false;
        }
      });
    });
  };

  window.uiInitRowLinks = function () {
    Array.prototype.forEach.call(document.querySelectorAll('tr[data-href]'), function (row) {
      row.setAttribute('tabindex', '0');
      function open() { window.location.href = row.dataset.href; }
      row.addEventListener('click', function (event) {
        if (event.target.closest('a, button, input, select, label')) return;
        open();
      });
      row.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });
    });
  };

  window.uiInitSearchFilter = function (inputSelector, rowSelector) {
    const input = document.querySelector(inputSelector);
    const rows = document.querySelectorAll(rowSelector);
    if (!input) return;
    input.addEventListener('input', function () {
      const term = input.value.trim().toLowerCase();
      Array.prototype.forEach.call(rows, function (row) {
        row.classList.toggle('d-none', term !== '' && row.textContent.toLowerCase().indexOf(term) === -1);
      });
    });
  };

  window.uiToast = function (message, category) {
    const container = document.getElementById('toastContainer');
    const type = categories.includes(category) ? category : 'info';
    const toast = document.createElement('div');
    toast.className = 'toast toast-' + type;
    toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');

    const body = document.createElement('div');
    body.className = 'toast-body d-flex align-items-start gap-2';
    const text = document.createElement('div');
    text.className = 'flex-grow-1';
    const parts = String(message).split(' :: ');
    text.textContent = parts[0];
    if (parts.length > 1 && parts[parts.length - 1].startsWith('/')) {
      const link = document.createElement('a');
      link.href = parts[parts.length - 1];
      link.className = 'ms-2 alert-link';
      link.textContent = 'Open customer';
      text.append(link);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'btn-close';
    close.setAttribute('data-bs-dismiss', 'toast');
    close.setAttribute('aria-label', 'Close');
    body.append(text, close);
    toast.append(body);
    container.append(toast);
    window.bootstrap.Toast.getOrCreateInstance(toast, { autohide: true, delay: 4500 }).show();
  };
  window.uiInitNewItemModals = function () {
    Array.prototype.forEach.call(document.querySelectorAll('[data-item-form]'), function (form) {
      const modalElement = form.closest('[data-item-modal]');
      const modal = modalElement && window.bootstrap
        ? window.bootstrap.Modal.getOrCreateInstance(modalElement)
        : null;
      const submit = form.querySelector('[data-item-submit]');
      const warningBox = form.querySelector('[data-item-warning]');
      const fields = {};
      Array.prototype.forEach.call(form.querySelectorAll('[data-item-field]'), function (input) {
        fields[input.dataset.itemField] = {
          input: input,
          error: form.querySelector('[data-item-error="' + input.dataset.itemField + '"]'),
        };
      });

      function clearErrors() {
        Object.keys(fields).forEach(function (key) {
          fields[key].input.classList.remove('is-invalid');
          if (fields[key].error) fields[key].error.textContent = '';
        });
        if (warningBox) {
          warningBox.classList.add('d-none');
          warningBox.textContent = '';
        }
      }

      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        clearErrors();
        if (submit) submit.disabled = true;
        try {
          const payload = {};
          Object.keys(fields).forEach(function (key) {
            const input = fields[key].input;
            payload[key] = input.type === 'checkbox' ? input.checked : input.value;
          });
          const response = await fetch(form.dataset.itemUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await response.json();
          if (!response.ok) {
            if (data.error) window.uiToast(data.error, 'danger');
            if (warningBox) {
              warningBox.textContent = data.error || 'Could not create item.';
              warningBox.classList.remove('d-none');
            }
            return;
          }
          const label = data.name + ' Â· ' + data.sku + ' Â· ' + data.stock_on_hand + ' in stock Â· ' + formatMoney(data.rent_daily_rate) + '/day';
          const saleLabel = data.name + ' Â· ' + data.sku + ' Â· ' + data.stock_on_hand + ' in stock Â· ' + formatMoney(data.sale_price);
          const selectTarget = modalElement && modalElement.dataset.targetRow;
          Array.prototype.forEach.call(document.querySelectorAll('select[name="item_id"]'), function (select) {
            select.add(new Option(label, String(data.id), false, false));
            const option = select.options[select.options.length - 1];
            option.setAttribute('data-price', data.rent_daily_rate);
            option.setAttribute('data-deposit', data.deposit_amount);
            option.setAttribute('data-stock', String(data.stock_on_hand));
          });
          Array.prototype.forEach.call(document.querySelectorAll('select[name="sale_item_id"]'), function (select) {
            select.add(new Option(saleLabel, String(data.id), false, false));
            const option = select.options[select.options.length - 1];
            option.setAttribute('data-price', data.sale_price);
            option.setAttribute('data-stock', String(data.stock_on_hand));
          });
          let row = selectTarget ? document.querySelector(selectTarget) : null;
          if (!row) {
            const rentalRows = Array.prototype.slice.call(
              document.querySelectorAll('#rentalItemsBody tr')
            );
            row = rentalRows.find(function (candidate) {
              const select = candidate.querySelector('select[name="item_id"]');
              return select && !select.value;
            }) || rentalRows[0];
          }
          if (row) {
            const select = row.querySelector('select[name="item_id"]') || row.querySelector('select[name="sale_item_id"]');
            if (select) {
              select.value = String(data.id);
              select.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }
          (data.warnings || []).forEach(function (warning) { window.uiToast(warning, 'warning'); });
          form.reset();
          if (modal) modal.hide();
          window.uiToast('Item added.', 'success');
          document.dispatchEvent(new Event('rental-form-refresh'));
        } catch (error) {
          window.uiToast('Could not create item.', 'danger');
        } finally {
          if (submit) submit.disabled = false;
        }
      });
    });
  };

  window.uiInitRentalForm = function (customerSites) {
    const sites = customerSites || {};
    const form = document.querySelector('[data-rental-form]');
    if (!form) return;

    const rentalBody = document.querySelector('#rentalItemsBody');
    const saleBody = document.querySelector('#saleItemsBody');
    const depositInput = form.querySelector('[name="deposit_amount"]');
    let depositEdited = false;
    if (depositInput) {
      depositInput.addEventListener('input', function () { depositEdited = true; });
    }

    function moneyText(value) {
      const number = Number(value) || 0;
      return 'Rs. ' + number.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function updateSummary() {
      let daily = 0;
      let saleSubtotal = 0;
      let depositTotal = 0;
      Array.prototype.forEach.call(rentalBody.querySelectorAll('tr'), function (row) {
        const select = row.querySelector('select[name="item_id"]');
        const qty = Number((row.querySelector('input[name="quantity"]') || {}).value || 0);
        const option = select && select.selectedOptions[0];
        if (!option || !option.value) return;
        daily += Number(option.getAttribute('data-price') || 0) * qty;
        depositTotal += Number(option.getAttribute('data-deposit') || 0) * qty;
      });
      Array.prototype.forEach.call(saleBody.querySelectorAll('tr'), function (row) {
        const qty = Number((row.querySelector('input[name="sale_quantity"]') || {}).value || 0);
        const priceInput = row.querySelector('input[name="sale_unit_price"]');
        const select = row.querySelector('select[name="sale_item_id"]');
        const option = select && select.selectedOptions[0];
        const fallback = option ? Number(option.getAttribute('data-price') || 0) : 0;
        const price = priceInput && priceInput.value !== '' ? Number(priceInput.value || 0) : fallback;
        saleSubtotal += price * qty;
      });
      Array.prototype.forEach.call(form.querySelectorAll('[data-rental-daily-total]'), function (el) {
        el.textContent = moneyText(daily);
      });
      const saleTotalEl = form.querySelector('[data-rental-sale-total]');
      if (saleTotalEl) saleTotalEl.textContent = moneyText(saleSubtotal);
      const depositTotalEl = form.querySelector('[data-rental-deposit-total]');
      if (depositTotalEl) depositTotalEl.textContent = moneyText(depositInput ? depositInput.value : depositTotal);
      if (depositInput && !depositEdited) {
        depositInput.value = depositTotal.toFixed(2);
        if (depositTotalEl) depositTotalEl.textContent = moneyText(depositTotal);
      }
    }

    function cloneRow(templateId, body) {
      const template = document.getElementById(templateId);
      if (!template) return null;
      const row = template.content.firstElementChild.cloneNode(true);
      body.append(row);
      return row;
    }

    function normalizeRow(row, body, templateId) {
      const rows = body.querySelectorAll('tr');
      if (rows.length > 1) {
        row.remove();
      } else {
        const selects = row.querySelectorAll('select');
        const inputs = row.querySelectorAll('input');
        Array.prototype.forEach.call(selects, function (select) { select.selectedIndex = 0; });
        Array.prototype.forEach.call(inputs, function (input) {
          if (input.name.indexOf('price') !== -1) input.value = '';
          else input.value = '1';
        });
      }
      updateSummary();
    }

    form.addEventListener('change', function (event) {
      if (event.target.matches('select[name="sale_item_id"]')) {
        const row = event.target.closest('tr');
        const price = row && row.querySelector('input[name="sale_unit_price"]');
        const option = event.target.selectedOptions[0];
        if (price && option && option.value) price.value = option.getAttribute('data-price') || '';
      }
      if (event.target.matches('#customerSelect')) {
        const site = form.querySelector('#siteAddress');
        if (site) site.value = sites[String(event.target.value)] || '';
      }
      updateSummary();
    });
    form.addEventListener('input', function (event) {
      if (event.target.matches('input[name="quantity"], input[name="sale_quantity"], input[name="sale_unit_price"]')) {
        updateSummary();
      }
    });
    document.addEventListener('rental-form-refresh', updateSummary);

    Array.prototype.forEach.call(form.querySelectorAll('[data-add-row]'), function (button) {
      button.addEventListener('click', function () {
        const row = cloneRow(button.dataset.template.replace('#', ''), document.querySelector(button.dataset.addRow));
        updateSummary();
        if (row) {
          const select = row.querySelector('select');
          if (select) select.focus();
        }
      });
    });

    Array.prototype.forEach.call([rentalBody, saleBody], function (body) {
      body.addEventListener('click', function (event) {
        const insert = event.target.closest('[data-insert-row]');
        const remove = event.target.closest('[data-remove-row]');
        if (insert) {
          const row = insert.closest('tr');
          const template = document.getElementById(insert.dataset.template.replace('#', ''));
          if (!template) return;
          const copy = template.content.firstElementChild.cloneNode(true);
          row.after(copy);
          updateSummary();
          const select = copy.querySelector('select');
          if (select) select.focus();
        } else if (remove) {
          normalizeRow(remove.closest('tr'), body, remove.dataset.template);
        }
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-bs-toggle="modal"][data-bs-target="#newItemModal"]'), function (button) {
      button.addEventListener('click', function () {
        const modal = document.getElementById('newItemModal');
        if (!modal) return;
        const row = button.closest('tr');
        if (row) modal.dataset.targetRow = '#' + (row.id || '');
        else modal.dataset.targetRow = '';
      });
    });

    updateSummary();
  };
  window.uiInitSaleFormRows = function () {
    const form = document.querySelector('#saleForm');
    if (!form) return;
    const tbody = form.querySelector('tbody');
    if (!tbody) return;
    tbody.addEventListener('click', function (event) {
      const insert = event.target.closest('[data-insert-row]');
      if (!insert) return;
      const template = document.getElementById(insert.dataset.insertRow.replace('#', ''));
      if (!template) return;
      const row = template.content.firstElementChild.cloneNode(true);
      insert.closest('tr').after(row);
      document.dispatchEvent(new Event('sale-form-refresh'));
      const select = row.querySelector('select');
      if (select) select.focus();
    });
    Array.prototype.forEach.call(form.querySelectorAll('[data-remove-row]'), function (button) {
      button.addEventListener('click', function () {
        const row = button.closest('tr');
        if (tbody.querySelectorAll('tr').length > 1) row.remove();
        else {
          const select = row.querySelector('select');
          const qty = row.querySelector('input[name="quantity"]');
          if (select) select.selectedIndex = 0;
          if (qty) qty.value = '1';
        }
        document.dispatchEvent(new Event('sale-form-refresh'));
      });
    });
    document.addEventListener('sale-form-refresh', function () {
      form.dispatchEvent(new Event('change', { bubbles: true }));
    });
    document.addEventListener('rental-form-refresh', function () {
      form.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
})();
