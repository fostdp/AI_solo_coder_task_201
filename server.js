const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const { RentalStateMachine, UMBRELLA_STATES, RENTAL_STATES, OVERDUE_HOURS, DEPOSIT_CONFIG, CREDIT_CONFIG } = require('./lib/rentalStateMachine');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'frontend')));

const stateMachine = new RentalStateMachine();
stateMachine.init();

app.get('/api/stations', (req, res) => {
  res.json(stateMachine.getStationsWithCounts());
});

app.get('/api/stations/:id', (req, res) => {
  const station = stateMachine.getStationById(req.params.id);
  
  if (!station) {
    return res.status(404).json({ error: '伞桩不存在' });
  }

  const umbrellas = stateMachine.getAvailableUmbrellasAtStation(req.params.id);
  res.json({
    ...station,
    available_umbrellas: umbrellas.length,
    umbrellas
  });
});

app.post('/api/rentals', (req, res) => {
  const { station_id, user_id, umbrella_id } = req.body;
  const result = stateMachine.borrow(station_id, user_id, umbrella_id);

  if (!result.success) {
    return res.status(400).json({ error: result.error, errors: result.errors });
  }

  res.json({
    id: result.rental.id,
    umbrella_id: result.rental.umbrella_id,
    station_id: result.rental.station_from,
    start_time: result.rental.start_time,
    deposit: result.deposit,
    credit_score: result.user.credit_score
  });
});

app.post('/api/rentals/:id/return', (req, res) => {
  const { station_id } = req.body;
  const rentalId = parseInt(req.params.id);
  
  const result = stateMachine.returnUmbrella(rentalId, station_id);

  if (!result.success) {
    return res.status(400).json({ error: result.error, errors: result.errors });
  }

  res.json({
    id: result.rental.id,
    umbrella_id: result.rental.umbrella_id,
    station_from: result.rental.station_from,
    station_to: result.rental.station_to,
    end_time: result.rental.end_time,
    credit_change: result.credit_change,
    deposit_result: result.deposit_result,
    station_status: result.station_status
  });
});

app.get('/api/rentals', (req, res) => {
  const { user_id } = req.query;
  let result = user_id 
    ? stateMachine.getRentalsByUser(user_id)
    : [...stateMachine.rentals];
  
  result = result.map(r => ({
    ...r,
    overdue: r.status === RENTAL_STATES.ACTIVE ? stateMachine.getOverdueInfo(r.start_time) : null
  }));
  
  result.sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
  res.json(result);
});

app.get('/api/rentals/active', (req, res) => {
  const { user_id } = req.query;
  if (!user_id) {
    return res.status(400).json({ error: '缺少用户ID' });
  }

  const rental = stateMachine.getActiveRentalForUser(user_id);
  
  if (!rental) {
    return res.json(null);
  }

  const stationFrom = stateMachine.getStationById(rental.station_from);
  const overdueInfo = stateMachine.getOverdueInfo(rental.start_time);
  
  res.json({
    ...rental,
    station_from_name: stationFrom ? stationFrom.name : rental.station_from,
    station_from_address: stationFrom ? stationFrom.address : '',
    overdue: overdueInfo
  });
});

app.get('/api/users/:user_id/credit', (req, res) => {
  const creditInfo = stateMachine.getUserCreditInfo(req.params.user_id);
  res.json(creditInfo);
});

app.get('/api/users/:user_id', (req, res) => {
  const user = stateMachine.getUser(req.params.user_id);
  if (!user) {
    return res.status(404).json({ error: '用户不存在' });
  }
  res.json(user);
});

app.post('/api/users/:user_id/credit', (req, res) => {
  const { change, reason } = req.body;
  if (change === undefined || !reason) {
    return res.status(400).json({ error: '缺少必要参数' });
  }

  const result = stateMachine.updateCreditScore(
    req.params.user_id,
    change,
    reason,
    change < 0,
    { manual: true }
  );

  res.json({
    success: true,
    old_score: result.old_score,
    new_score: result.new_score,
    change,
    reason
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    overdue_hours: OVERDUE_HOURS,
    deposit_config: DEPOSIT_CONFIG,
    credit_config: CREDIT_CONFIG
  });
});

app.get('/api/system/overdue-rentals', (req, res) => {
  const overdueRentals = stateMachine.getOverdueRentals().map(r => {
    const stationFrom = stateMachine.getStationById(r.station_from);
    return {
      ...r,
      station_from_name: stationFrom ? stationFrom.name : r.station_from
    };
  });
  
  res.json({
    count: overdueRentals.length,
    overdue_threshold_hours: stateMachine.overdueHours,
    rentals: overdueRentals
  });
});

app.listen(PORT, () => {
  console.log(`共享雨伞应用服务已启动: http://localhost:${PORT}`);
});
