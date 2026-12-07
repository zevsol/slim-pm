export function fillSelectOptions(select, items, preferred = select?.value) {
  if (!select) return;
  select.replaceChildren();
  for (const item of items) {
    const option = select.ownerDocument.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    select.appendChild(option);
  }
  if (preferred && items.some((item) => item.value === preferred)) select.value = preferred;
  else if (items.length > 0) select.value = items[0].value;
}

export function emptyMessage(document, message) {
  const empty = document.createElement("div");
  empty.className = "empty-box";
  empty.textContent = message;
  return empty;
}
