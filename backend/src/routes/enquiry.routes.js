const router = require('express').Router();
const ctrl = require('../controllers/enquiry.controller');
const { protect } = require('../middleware/auth.middleware');

router.use(protect);

router.get('/',           ctrl.getAll);
router.post('/import',    ctrl.bulkImport);
router.post('/',          ctrl.create);
router.put('/:id',        ctrl.update);
router.patch('/:id/status', ctrl.updateStatus);
router.delete('/',          ctrl.removeAll);
router.delete('/:id',     ctrl.remove);

module.exports = router;
