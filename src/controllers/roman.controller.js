const { toRoman, MIN, MAX } = require('../services/roman.service');
const { ApiError } = require('../middleware/errors');

// Проверяем ввод: только целое число без пробелов, точек и букв
function parseNumber(raw) {
  if (raw === undefined || raw === null || raw === '') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Не передано число',
      [{ field: 'number', message: 'Параметр number обязателен' }]);
  }
  if (Array.isArray(raw) || typeof raw === 'object' || typeof raw === 'boolean') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Передано несколько значений или неверный тип',
      [{ field: 'number', message: 'Нужно одно целое число' }]);
  }
  const text = String(raw).trim();
  if (!/^[+-]?\d+$/.test(text)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Значение не является целым числом',
      [{ field: 'number', message: `«${raw}» не является целым числом` }]);
  }
  const number = Number(text);
  if (number < MIN || number > MAX) {
    throw new ApiError(400, 'NUMBER_OUT_OF_RANGE', `Число должно быть в диапазоне от ${MIN} до ${MAX}`,
      [{ field: 'number', message: `${text} вне диапазона [${MIN}, ${MAX}]` }]);
  }
  return number;
}

// GET берёт число из строки запроса, POST — из JSON-тела
function convert(req, res, next) {
  try {
    const raw = req.method === 'GET' ? req.query.number : (req.body || {}).number;
    const number = parseNumber(raw);
    const roman = toRoman(number);
    console.log(`[roman] ${number} -> ${roman}`); // вывод результата на экран сервера
    res.status(200).json({ data: { number, roman } });
  } catch (err) {
    next(err);
  }
}

module.exports = { convert, parseNumber };
