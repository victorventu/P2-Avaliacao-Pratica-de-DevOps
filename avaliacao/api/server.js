const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');

const app = express();
const PORT = process.env.PORT || 3000;

// Origem(ns) permitida(s) para CORS: a aplicação web da VM1
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://192.168.122.71').split(',');

const corsOptions = {
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type']
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions)); // responde ao preflight OPTIONS
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'db',
  user: process.env.DB_USER || 'livraria',
  password: process.env.DB_PASSWORD || 'livraria123',
  database: process.env.DB_NAME || 'livraria',
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true
});

async function iniciarBanco() {
  for (let i = 1; i <= 30; i++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS livros (
          id INT AUTO_INCREMENT PRIMARY KEY,
          titulo VARCHAR(255) NOT NULL,
          autor VARCHAR(255) NOT NULL,
          preco DECIMAL(10,2) NOT NULL,
          estoque INT NOT NULL
        )`);
      console.log('Banco pronto.');
      return;
    } catch (err) {
      console.log(`Aguardando MySQL (${i}/30): ${err.code || err.message}`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  throw new Error('MySQL indisponível');
}

app.post('/livro', async (req, res) => {
  const { titulo, autor, preco, estoque } = req.body || {};
  const precoNum = Number(preco);
  const estoqueNum = Number(estoque);

  if (!titulo || !autor || !Number.isFinite(precoNum) || precoNum < 0 ||
      !Number.isInteger(estoqueNum) || estoqueNum < 0) {
    return res.status(400).json({ erro: 'Dados inválidos. Envie titulo, autor, preco (decimal) e estoque (inteiro).' });
  }

  try {
    const [r] = await pool.execute(
      'INSERT INTO livros (titulo, autor, preco, estoque) VALUES (?, ?, ?, ?)',
      [String(titulo).trim(), String(autor).trim(), precoNum, estoqueNum]
    );
    res.status(201).json({ id: r.insertId, titulo, autor, preco: precoNum, estoque: estoqueNum });
  } catch (err) {
    console.error(err);
    res.status(500).json({ erro: 'Erro ao gravar no banco.' });
  }
});

app.get('/livros', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, titulo, autor, preco, estoque FROM livros ORDER BY id');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ erro: 'Erro ao consultar o banco.' });
  }
});

iniciarBanco()
  .then(() => app.listen(PORT, '0.0.0.0', () => console.log(`API na porta ${PORT}`)))
  .catch(err => { console.error(err); process.exit(1); });
