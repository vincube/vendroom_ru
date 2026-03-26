const express = require('express');
const router = express.Router();
const { apiProxy } = require('../services/apiProxy');
const ctrl = require('../controllers/creationController');

router.post('/getProducts', (req, res) => apiProxy(req, res, ctrl.getProducts));
router.post('/getIngredients', (req, res) => apiProxy(req, res, ctrl.getIngredients));
// Fetch single recipe by id to resolve ingredient mapping by recipe
router.post('/getRecipe', (req, res) => apiProxy(req, res, ctrl.getRecipeById));
router.post('/productMatrix', (req, res) => apiProxy(req, res, ctrl.productMatrix));
router.post('/updateProductMatrix', (req, res) => apiProxy(req, res, ctrl.updateProductMatrix));
router.post('/deleteProductMatrix', (req, res) => apiProxy(req, res, ctrl.deleteProductMatrix));
router.post('/createFullProductStack_NEW', (req, res) => apiProxy(req, res, ctrl.createFullProductStack_NEW));
router.post('/deleteProductCascade', (req, res) => apiProxy(req, res, ctrl.deleteProductCascade));
router.post('/updateFullProductStackName', (req, res) => apiProxy(req, res, ctrl.updateFullProductStackName));
router.post('/getOrCreateProductMatrixByName', (req, res) => apiProxy(req, res, ctrl.getOrCreateProductMatrixByName));
router.post('/getLocalProducts', ctrl.getLocalProducts); // New route for local products
router.post('/importProductsForOwner', (req, res) => apiProxy(req, res, ctrl.importProductsForOwner));

module.exports = router;
