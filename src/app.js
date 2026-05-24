const express = require('express');
const mongoose = require('mongoose');
require('dotenv').config();

const reconcileRoutes = require('./routes/reconcile');

const app = express();
app.use(express.json());

// Routes
app.use('/', reconcileRoutes);

// MongoDB connection
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    app.listen(process.env.PORT, () => {
      console.log(`Server running on port ${process.env.PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });