// Local server: npm start  ->  http://localhost:4310
const express = require('express');
const path = require('path');
const app = require('./app');

app.use(express.static(path.join(__dirname, '..', 'public')));
const PORT = process.env.PORT || 4310;
app.listen(PORT, () => console.log(`Qalaika CRM running at http://localhost:${PORT}`));
