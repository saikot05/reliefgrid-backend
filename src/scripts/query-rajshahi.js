const { Client } = require('pg');
const client = new Client({
  user: 'reliefgrid',
  host: 'localhost',
  port: 5433,
  database: 'reliefgrid',
  password: '2303049',
});
client.connect()
  .then(() => client.query('SELECT id, name FROM "regions" WHERE name = $1', ['Rajshahi']))
  .then(res => {
    console.log(JSON.stringify(res.rows[0]));
  })
  .catch(err => console.error('Error:', err))
  .finally(() => client.end());
