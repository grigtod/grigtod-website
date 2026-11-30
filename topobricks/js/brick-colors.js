export const brickColors = [
  ['White', '#f4f4f4'], ['Black', '#05131d'], ['Light Bluish Gray', '#a0a5a9'], ['Dark Bluish Gray', '#6c6e68'],
  ['Red', '#c91a09'], ['Dark Red', '#720e0f'], ['Blue', '#0055bf'], ['Dark Blue', '#0a3463'],
  ['Yellow', '#f2cd37'], ['Orange', '#fe8a18'], ['Green', '#237841'], ['Dark Green', '#184632'],
  ['Lime', '#bbd800'], ['Tan', '#e4cd9e'], ['Reddish Brown', '#582a12'], ['Sand Green', '#607d62']
];

export function fillColorSelects() {
  document.querySelectorAll('[data-color]').forEach(select => {
    select.replaceChildren(...brickColors.map(([name, value]) => new Option(name, value)));
    select.value = select.dataset.color;
  });
}
