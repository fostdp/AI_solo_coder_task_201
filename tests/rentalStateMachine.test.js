const { 
  RentalStateMachine, 
  UMBRELLA_STATES, 
  RENTAL_STATES, 
  OVERDUE_HOURS 
} = require('../lib/rentalStateMachine');

function createTestFixtures() {
  const stations = [
    { id: 'ST001', name: '站点1', address: '地址1', latitude: 39.9, longitude: 116.4, capacity: 5, created_at: new Date().toISOString() },
    { id: 'ST002', name: '站点2', address: '地址2', latitude: 39.901, longitude: 116.401, capacity: 3, created_at: new Date().toISOString() },
    { id: 'ST003', name: '站点3', address: '地址3', latitude: 39.902, longitude: 116.402, capacity: 1, created_at: new Date().toISOString() }
  ];

  const umbrellas = [
    { id: 'UM001', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM002', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM003', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM004', station_id: 'ST002', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM005', station_id: 'ST002', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM006', station_id: 'ST003', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() }
  ];

  return { stations, umbrellas };
}

describe('RentalStateMachine', () => {
  let sm;

  beforeEach(() => {
    sm = new RentalStateMachine();
    const { stations, umbrellas } = createTestFixtures();
    sm.initWithCustomData(stations, umbrellas);
  });

  describe('初始化', () => {
    test('应该正确初始化测试数据', () => {
      expect(sm.stations.length).toBe(3);
      expect(sm.umbrellas.length).toBe(6);
      expect(sm.rentals.length).toBe(0);
    });

    test('应该有正确的雨伞状态', () => {
      sm.umbrellas.forEach(u => {
        expect(u.status).toBe(UMBRELLA_STATES.AVAILABLE);
      });
    });

    test('getStationsWithCounts 应该返回正确的可用数量', () => {
      const stations = sm.getStationsWithCounts();
      
      const st001 = stations.find(s => s.id === 'ST001');
      expect(st001.available_umbrellas).toBe(3);
      
      const st002 = stations.find(s => s.id === 'ST002');
      expect(st002.available_umbrellas).toBe(2);
      
      const st003 = stations.find(s => s.id === 'ST003');
      expect(st003.available_umbrellas).toBe(1);
    });
  });

  describe('借伞流程 (borrow)', () => {
    test('正常借伞：雨伞状态应变为 in_use', () => {
      const result = sm.borrow('ST001', 'USER001');
      
      expect(result.success).toBe(true);
      expect(result.umbrella.status).toBe(UMBRELLA_STATES.IN_USE);
      expect(result.umbrella.station_id).toBeNull();
      expect(result.rental.status).toBe(RENTAL_STATES.ACTIVE);
    });

    test('正常借伞：借还记录应正确创建', () => {
      const result = sm.borrow('ST001', 'USER001');
      
      expect(result.rental.user_id).toBe('USER001');
      expect(result.rental.station_from).toBe('ST001');
      expect(result.rental.start_time).toBeDefined();
      expect(result.rental.end_time).toBeNull();
    });

    test('正常借伞：伞桩可用数量应减少', () => {
      const before = sm.getAvailableUmbrellasAtStation('ST001').length;
      sm.borrow('ST001', 'USER001');
      const after = sm.getAvailableUmbrellasAtStation('ST001').length;
      
      expect(after).toBe(before - 1);
    });

    test('借伞失败：缺少参数', () => {
      const result1 = sm.borrow(null, 'USER001');
      expect(result1.success).toBe(false);
      
      const result2 = sm.borrow('ST001', null);
      expect(result2.success).toBe(false);
    });

    test('借伞失败：伞桩不存在', () => {
      const result = sm.borrow('INVALID_STATION', 'USER001');
      expect(result.success).toBe(false);
      expect(result.error).toContain('伞桩不存在');
    });

    test('借伞失败：用户有未归还的雨伞', () => {
      sm.borrow('ST001', 'USER001');
      const result = sm.borrow('ST002', 'USER001');
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('未归还');
    });

    test('借伞失败：伞桩无可用雨伞', () => {
      sm.borrow('ST003', 'USER001');
      const result = sm.borrow('ST003', 'USER002');
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('暂无可用雨伞');
    });

    test('Bug1修复：同一把雨伞不能被连续借出', () => {
      const result1 = sm.borrow('ST001', 'USER001', 'UM001');
      expect(result1.success).toBe(true);
      expect(result1.umbrella.id).toBe('UM001');

      const umbrella = sm.getUmbrellaById('UM001');
      expect(umbrella.status).toBe(UMBRELLA_STATES.IN_USE);

      const activeRental = sm.rentals.find(r => r.umbrella_id === 'UM001' && r.status === RENTAL_STATES.ACTIVE);
      expect(activeRental).toBeDefined();

      const result2 = sm.canBorrow('ST001', 'USER002', 'UM001');
      expect(result2.canBorrow).toBe(false);
      expect(result2.errors).toContain('该雨伞不可用或不存在');
    });

    test('Bug1修复：雨伞已在租用时拒绝借出', () => {
      sm.borrow('ST001', 'USER001', 'UM001');
      
      sm.rentals.push({
        id: 999,
        umbrella_id: 'UM002',
        user_id: 'OTHER_USER',
        station_from: 'ST001',
        station_to: null,
        start_time: new Date().toISOString(),
        end_time: null,
        status: RENTAL_STATES.ACTIVE
      });

      const result = sm.canBorrow('ST001', 'USER002', 'UM002');
      expect(result.canBorrow).toBe(false);
      expect(result.errors).toContain('该雨伞已被借出');
    });
  });

  describe('还伞流程 (returnUmbrella)', () => {
    test('正常还伞：雨伞状态应变回 available', () => {
      const borrowResult = sm.borrow('ST001', 'USER001', 'UM001');
      expect(borrowResult.success).toBe(true);
      
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      expect(returnResult.success).toBe(true);
      
      const umbrella = sm.getUmbrellaById('UM001');
      expect(umbrella.status).toBe(UMBRELLA_STATES.AVAILABLE);
      expect(umbrella.station_id).toBe('ST002');
    });

    test('正常还伞：借还记录状态应变为 completed', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      const rental = sm.getRentalById(borrowResult.rental.id);
      expect(rental.status).toBe(RENTAL_STATES.COMPLETED);
      expect(rental.end_time).toBeDefined();
      expect(rental.station_to).toBe('ST002');
    });

    test('还伞到任意桩：可以归还到不同的伞桩', () => {
      const borrowResult = sm.borrow('ST003', 'USER001');
      expect(borrowResult.success).toBe(true);
      
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST001');
      expect(returnResult.success).toBe(true);
      
      const umbrella = sm.getUmbrellaById(borrowResult.umbrella.id);
      expect(umbrella.station_id).toBe('ST001');
    });

    test('还伞失败：缺少归还伞桩ID', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      const result = sm.returnUmbrella(borrowResult.rental.id, null);
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('缺少归还伞桩ID');
    });

    test('还伞失败：借还记录不存在', () => {
      const result = sm.returnUmbrella(999, 'ST001');
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('借还记录不存在');
    });

    test('还伞失败：借还记录已完成', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      const result = sm.returnUmbrella(borrowResult.rental.id, 'ST003');
      expect(result.success).toBe(false);
      expect(result.error).toContain('借还记录不存在或已归还');
    });

    test('还伞失败：目标伞桩不存在', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      const result = sm.returnUmbrella(borrowResult.rental.id, 'INVALID_STATION');
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('目标伞桩不存在');
    });

    test('Bug2修复：伞桩容量满时不能归还', () => {
      const result = sm.getStationsWithCounts();
      const st003 = result.find(s => s.id === 'ST003');
      expect(st003.capacity).toBe(1);
      expect(st003.available_umbrellas).toBe(1);

      const borrowResult = sm.borrow('ST001', 'USER001');
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST003');
      
      expect(returnResult.success).toBe(false);
      expect(returnResult.error).toContain('容量已满');
    });

    test('Bug2修复：归还后数量不能超过容量', () => {
      const stations = [
        { id: 'ST001', name: '站点1', address: '地址1', latitude: 39.9, longitude: 116.4, capacity: 2, created_at: new Date().toISOString() }
      ];
      const umbrellas = [
        { id: 'UM001', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
        { id: 'UM002', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
        { id: 'UM003', station_id: 'ST002', status: UMBRELLA_STATES.IN_USE, created_at: new Date().toISOString() }
      ];
      
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas);
      
      testSm.rentals.push({
        id: 1,
        umbrella_id: 'UM003',
        user_id: 'USER001',
        station_from: 'ST002',
        station_to: null,
        start_time: new Date().toISOString(),
        end_time: null,
        status: RENTAL_STATES.ACTIVE
      });

      const beforeCount = testSm.getAvailableUmbrellasAtStation('ST001').length;
      expect(beforeCount).toBe(2);

      const result = testSm.returnUmbrella(1, 'ST001');
      expect(result.success).toBe(false);
      
      const afterCount = testSm.getAvailableUmbrellasAtStation('ST001').length;
      expect(afterCount).toBe(2);
    });
  });

  describe('借还状态组合测试', () => {
    test('完整借还流程：借伞 -> 使用 -> 还伞', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      expect(borrowResult.success).toBe(true);
      
      const umbrellaAfterBorrow = sm.getUmbrellaById(borrowResult.umbrella.id);
      expect(umbrellaAfterBorrow.status).toBe(UMBRELLA_STATES.IN_USE);
      
      const rental = sm.getActiveRentalForUser('USER001');
      expect(rental).toBeDefined();
      
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      expect(returnResult.success).toBe(true);
      
      const umbrellaAfterReturn = sm.getUmbrellaById(borrowResult.umbrella.id);
      expect(umbrellaAfterReturn.status).toBe(UMBRELLA_STATES.AVAILABLE);
      expect(umbrellaAfterReturn.station_id).toBe('ST002');
      
      const activeRental = sm.getActiveRentalForUser('USER001');
      expect(activeRental).toBeUndefined();
    });

    test('多用户借还：不相互影响', () => {
      const result1 = sm.borrow('ST001', 'USER001');
      const result2 = sm.borrow('ST002', 'USER002');
      
      expect(result1.success).toBe(true);
      expect(result2.success).toBe(true);
      
      expect(sm.getActiveRentalForUser('USER001')).toBeDefined();
      expect(sm.getActiveRentalForUser('USER002')).toBeDefined();
      
      sm.returnUmbrella(result1.rental.id, 'ST002');
      
      expect(sm.getActiveRentalForUser('USER001')).toBeUndefined();
      expect(sm.getActiveRentalForUser('USER002')).toBeDefined();
    });

    test('借还历史记录', () => {
      const result1 = sm.borrow('ST001', 'USER001');
      sm.returnUmbrella(result1.rental.id, 'ST002');
      
      const result2 = sm.borrow('ST002', 'USER001');
      sm.returnUmbrella(result2.rental.id, 'ST001');
      
      const result3 = sm.borrow('ST001', 'USER001');
      
      const history = sm.getRentalsByUser('USER001');
      expect(history.length).toBe(3);
      
      const completed = history.filter(r => r.status === RENTAL_STATES.COMPLETED);
      const active = history.filter(r => r.status === RENTAL_STATES.ACTIVE);
      
      expect(completed.length).toBe(2);
      expect(active.length).toBe(1);
    });
  });

  describe('Bug3：逾期检测', () => {
    test('未逾期：使用时间在阈值内', () => {
      const startTime = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
      const isOverdue = sm.isOverdue(startTime);
      expect(isOverdue).toBe(false);
    });

    test('已逾期：使用时间超过阈值', () => {
      const startTime = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
      const isOverdue = sm.isOverdue(startTime);
      expect(isOverdue).toBe(true);
    });

    test('getOverdueInfo：返回正确的逾期信息', () => {
      const startTime = new Date(Date.now() - 24 * 60 * 60 * 1000 - 5 * 60 * 60 * 1000).toISOString();
      const info = sm.getOverdueInfo(startTime);
      
      expect(info.is_overdue).toBe(true);
      expect(info.hours_used).toBe(29);
      expect(info.overdue_hours).toBe(5);
    });

    test('getOverdueInfo：跨天逾期计算', () => {
      const startTime = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000 - 2 * 60 * 60 * 1000).toISOString();
      const info = sm.getOverdueInfo(startTime);
      
      expect(info.is_overdue).toBe(true);
      expect(info.days_overdue).toBe(3);
      expect(info.overdue_hours).toBe(50);
    });

    test('getOverdueRentals：返回所有逾期订单', () => {
      const now = Date.now();
      
      sm.borrow('ST001', 'USER001');
      
      sm.rentals.push({
        id: 2,
        umbrella_id: 'UM002',
        user_id: 'USER002',
        station_from: 'ST001',
        station_to: null,
        start_time: new Date(now - 24 * 60 * 60 * 1000 - 1000).toISOString(),
        end_time: null,
        status: RENTAL_STATES.ACTIVE
      });
      
      sm.rentals.push({
        id: 3,
        umbrella_id: 'UM004',
        user_id: 'USER003',
        station_from: 'ST002',
        station_to: null,
        start_time: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
        end_time: null,
        status: RENTAL_STATES.ACTIVE
      });

      const overdue = sm.getOverdueRentals();
      expect(overdue.length).toBe(2);
      
      const user2Overdue = overdue.find(r => r.user_id === 'USER002');
      const user3Overdue = overdue.find(r => r.user_id === 'USER003');
      
      expect(user2Overdue).toBeDefined();
      expect(user3Overdue).toBeDefined();
      expect(user2Overdue.overdue_info.is_overdue).toBe(true);
      expect(user3Overdue.overdue_info.is_overdue).toBe(true);
    });

    test('自定义逾期阈值', () => {
      const customSm = new RentalStateMachine();
      const { stations, umbrellas } = createTestFixtures();
      customSm.initWithCustomData(stations, umbrellas, 1);
      
      const startTime1 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      expect(customSm.isOverdue(startTime1)).toBe(false);
      
      const startTime2 = new Date(Date.now() - 90 * 60 * 1000).toISOString();
      expect(customSm.isOverdue(startTime2)).toBe(true);
    });

    test('传入指定时间进行逾期检测', () => {
      const startTime = '2024-01-01T10:00:00.000Z';
      const checkTime1 = '2024-01-01T20:00:00.000Z';
      const checkTime2 = '2024-01-03T10:00:00.000Z';
      
      expect(sm.isOverdue(startTime, checkTime1)).toBe(false);
      expect(sm.isOverdue(startTime, checkTime2)).toBe(true);
    });
  });

  describe('边界情况', () => {
    test('伞桩空时：不能借伞', () => {
      while (sm.getAvailableUmbrellasAtStation('ST001').length > 0) {
        const userId = `USER${Math.random()}`;
        sm.borrow('ST001', userId);
      }
      
      const result = sm.borrow('ST001', 'NEW_USER');
      expect(result.success).toBe(false);
      expect(result.error).toContain('暂无可用雨伞');
    });

    test('canBorrow 和 borrow 的一致性', () => {
      const canResult = sm.canBorrow('ST001', 'USER001');
      expect(canResult.canBorrow).toBe(true);
      
      const borrowResult = sm.borrow('ST001', 'USER001');
      expect(borrowResult.success).toBe(true);
      
      const canResult2 = sm.canBorrow('ST001', 'USER001');
      expect(canResult2.canBorrow).toBe(false);
    });

    test('canReturn 和 returnUmbrella 的一致性', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      
      const canResult = sm.canReturn(borrowResult.rental.id, 'ST002');
      expect(canResult.canReturn).toBe(true);
      
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      expect(returnResult.success).toBe(true);
      
      const canResult2 = sm.canReturn(borrowResult.rental.id, 'ST002');
      expect(canResult2.canReturn).toBe(false);
    });
  });

  describe('状态枚举', () => {
    test('UMBRELLA_STATES 应有正确的值', () => {
      expect(UMBRELLA_STATES.AVAILABLE).toBe('available');
      expect(UMBRELLA_STATES.IN_USE).toBe('in_use');
    });

    test('RENTAL_STATES 应有正确的值', () => {
      expect(RENTAL_STATES.ACTIVE).toBe('active');
      expect(RENTAL_STATES.COMPLETED).toBe('completed');
    });

    test('OVERDUE_HOURS 应有正确的默认值', () => {
      expect(OVERDUE_HOURS).toBe(24);
    });
  });
});
