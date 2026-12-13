const router = require('express').Router();
const ctrl = require('../controllers/purchaseBill.controller');
const { protect } = require('../middleware/auth.middleware');
const { uploadInvoicePdf } = require('../middleware/upload.middleware');

router.use(protect);

router.get('/',                       ctrl.getAll);
router.post('/',                      uploadInvoicePdf.single('pdf'), ctrl.create);
router.put('/:id',                    ctrl.update);
router.patch('/:id/payment-status',   ctrl.setPaymentStatus);
router.post('/:id/upload-pdf',        uploadInvoicePdf.single('pdf'), ctrl.uploadPdf);
router.delete('/:id',                 ctrl.remove);

module.exports = router;
