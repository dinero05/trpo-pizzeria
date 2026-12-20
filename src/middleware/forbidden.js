const { ApiError } = require('./errors');

// Middleware 403 FORBIDDEN — проверка ролей доступа к защищённым endpoint-ам
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(
          403,
          'FORBIDDEN',
          'Недостаточно прав доступа: роль текущей учётной записи не позволяет выполнить это действие'
        )
      );
    }
    return next();
  };
}

module.exports = { requireRole };
