const MIN = 1;
const MAX = 3999;

const SYMBOLS = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

// Жадный алгоритм: берём самый большой подходящий символ, пока число не станет нулём
function toRoman(number) {
  let rest = number;
  let result = '';
  for (const [value, symbol] of SYMBOLS) {
    while (rest >= value) {
      result += symbol;
      rest -= value;
    }
  }
  return result;
}

module.exports = { toRoman, MIN, MAX };
