// ---------- Add Amount (manual cash-in) ----------
  // ---------- Generic modal helpers ----------
  function openModal(id){ document.getElementById(id).classList.add('open'); }
  function closeModal(id){ document.getElementById(id).classList.remove('open'); }
  function wireModePills(containerId){
    document.querySelectorAll(`#${containerId} .mode-pill`).forEach(p => {
      p.addEventListener('click', () => {
        document.querySelectorAll(`#${containerId} .mode-pill`).forEach(x => x.classList.remove('selected'));
        p.classList.add('selected');
      });
    });
  }
  function getSelectedMode(containerId){
    const el = document.querySelector(`#${containerId} .mode-pill.selected`);
    return el ? el.dataset.mode : null; // null when nothing is selected (e.g. a Credit invoice)
  }
  wireModePills('addAmountModePills');
  wireModePills('addExpenseModePills');
  wireModePills('transferDirectionPills');
  wireModePills('editInvModePills');
  wireModePills('editPaymentModePills');
