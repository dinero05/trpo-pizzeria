const { Router } = require('express');
const { convert } = require('../controllers/roman.controller');

const router = Router();

router.get('/', convert);   // GET  /api/v1/roman?number=1994
router.post('/', convert);  // POST /api/v1/roman  { "number": 1994 }

module.exports = router;
