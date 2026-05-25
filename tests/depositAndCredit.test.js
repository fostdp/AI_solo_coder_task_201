const {
  RentalStateMachine,
  UMBRELLA_STATES,
  RENTAL_STATES,
  DEPOSIT_CONFIG,
  CREDIT_CONFIG,
  DepositService,
  CreditScoreCalculator
} = require('../lib/rentalStateMachine');

function createTestFixtures() {
  const stations = [
    { id: 'ST001', name: '站点1', address: '地址1', latitude: 39.9, longitude: 116.4, capacity: 5, created_at: new Date().toISOString() },
    { id: 'ST002', name: '站点2', address: '地址2', latitude: 39.901, longitude: 116.401, capacity: 3, created_at: new Date().toISOString() }
  ];

  const umbrellas = [
    { id: 'UM001', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM002', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() },
    { id: 'UM003', station_id: 'ST001', status: UMBRELLA_STATES.AVAILABLE, created_at: new Date().toISOString() }
  ];

  return { stations, umbrellas };
}

describe('DepositService', () => {
  let depositService;

  beforeEach(() => {
    depositService = new DepositService();
  });

  describe('押金等级计算', () => {
    test('信用分 ≥ 700：免押金', () => {
      const result = depositService.getRequiredDeposit(750);
      expect(result.amount).toBe(0);
      expect(result.description).toBe('免押金');
    });

    test('信用分 550-699：减免押金 49元', () => {
      const result1 = depositService.getRequiredDeposit(600);
      expect(result1.amount).toBe(49);
      expect(result1.description).toBe('减免押金');

      const result2 = depositService.getRequiredDeposit(550);
      expect(result2.amount).toBe(49);

      const result3 = depositService.getRequiredDeposit(699);
      expect(result3.amount).toBe(49);
    });

    test('信用分 < 550：全额押金 99元', () => {
      const result1 = depositService.getRequiredDeposit(549);
      expect(result1.amount).toBe(99);
      expect(result1.description).toBe('全额押金');

      const result2 = depositService.getRequiredDeposit(400);
      expect(result2.amount).toBe(99);

      const result3 = depositService.getRequiredDeposit(350);
      expect(result3.amount).toBe(99);
    });
  });

  describe('归还时押金处理', () => {
    test('按时归还：全额退还押金', () => {
      const result = depositService.calculateDepositOnReturn(false, 10, 99);
      expect(result.refund_amount).toBe(99);
      expect(result.penalty_amount).toBe(0);
      expect(result.description).toBe('全额退还');
    });

    test('逾期1天内：扣除10%押金', () => {
      const result = depositService.calculateDepositOnReturn(true, 12, 99);
      expect(result.penalty_rate).toBe(0.1);
      expect(result.penalty_amount).toBe(10);
      expect(result.refund_amount).toBe(89);
    });

    test('逾期1-3天：扣除25%押金', () => {
      const result = depositService.calculateDepositOnReturn(true, 60, 99);
      expect(result.penalty_rate).toBe(0.25);
      expect(result.penalty_amount).toBe(25);
      expect(result.refund_amount).toBe(74);
    });

    test('逾期7天以上：扣除50%押金', () => {
      const result = depositService.calculateDepositOnReturn(true, 200, 99);
      expect(result.penalty_rate).toBe(0.5);
      expect(result.penalty_amount).toBe(50);
      expect(result.refund_amount).toBe(49);
    });

    test('免押金用户逾期：无押金可扣', () => {
      const result = depositService.calculateDepositOnReturn(true, 30, 0);
      expect(result.penalty_amount).toBe(0);
      expect(result.refund_amount).toBe(0);
    });
  });
});

describe('CreditScoreCalculator', () => {
  let creditCalculator;

  beforeEach(() => {
    creditCalculator = new CreditScoreCalculator();
  });

  describe('信用分增减计算', () => {
    test('按时归还：+5分', () => {
      const result = creditCalculator.calculateReturnCreditChange(false, 10);
      expect(result.change).toBe(5);
      expect(result.is_penalty).toBe(false);
      expect(result.reason).toBe('按时归还');
    });

    test('逾期1天内：-10分', () => {
      const result = creditCalculator.calculateReturnCreditChange(true, 12);
      expect(result.change).toBe(-10);
      expect(result.is_penalty).toBe(true);
      expect(result.reason).toBe('逾期1天内');
    });

    test('逾期1-3天：-30分', () => {
      const result = creditCalculator.calculateReturnCreditChange(true, 72);
      expect(result.change).toBe(-30);
      expect(result.is_penalty).toBe(true);
      expect(result.reason).toBe('逾期3天内');
    });

    test('逾期7天以上：-50分', () => {
      const result = creditCalculator.calculateReturnCreditChange(true, 200);
      expect(result.change).toBe(-50);
      expect(result.is_penalty).toBe(true);
      expect(result.reason).toBe('逾期7天内');
    });
  });
});

describe('用户信用分系统', () => {
  let sm;

  beforeEach(() => {
    sm = new RentalStateMachine();
    const { stations, umbrellas } = createTestFixtures();
    sm.initWithCustomData(stations, umbrellas);
  });

  describe('用户初始化', () => {
    test('新用户应有初始信用分 700', () => {
      const user = sm.createOrGetUser('NEW_USER');
      expect(user.credit_score).toBe(700);
      expect(user.wallet_balance).toBe(0);
      expect(user.deposit_held).toBe(0);
      expect(user.credit_history.length).toBe(0);
      expect(user.total_rentals).toBe(0);
      expect(user.overdue_count).toBe(0);
    });

    test('可以指定初始信用分', () => {
      const user = sm.createOrGetUser('CUSTOM_USER', 650);
      expect(user.credit_score).toBe(650);
    });

    test('已存在用户信用分不被覆盖', () => {
      const user1 = sm.createOrGetUser('EXISTING_USER', 700);
      user1.credit_score = 680;
      
      const user2 = sm.createOrGetUser('EXISTING_USER', 800);
      expect(user2.credit_score).toBe(680);
    });
  });

  describe('信用分更新', () => {
    test('增加信用分', () => {
      const user = sm.createOrGetUser('USER001');
      const initialScore = user.credit_score;
      
      const result = sm.updateCreditScore('USER001', 5, '按时归还', false);
      
      expect(result.old_score).toBe(initialScore);
      expect(result.new_score).toBe(initialScore + 5);
      expect(user.credit_score).toBe(initialScore + 5);
    });

    test('减少信用分', () => {
      const user = sm.createOrGetUser('USER001');
      const initialScore = user.credit_score;
      
      const result = sm.updateCreditScore('USER001', -10, '逾期', true);
      
      expect(result.old_score).toBe(initialScore);
      expect(result.new_score).toBe(initialScore - 10);
      expect(user.overdue_count).toBe(1);
    });

    test('信用分不能低于最小值 350', () => {
      const user = sm.createOrGetUser('USER001', 360);
      
      const result = sm.updateCreditScore('USER001', -50, '严重逾期', true);
      
      expect(result.new_score).toBe(350);
      expect(user.credit_score).toBe(350);
    });

    test('信用分不能高于最大值 950', () => {
      const user = sm.createOrGetUser('USER001', 940);
      
      const result = sm.updateCreditScore('USER001', 30, '优秀用户', false);
      
      expect(result.new_score).toBe(950);
      expect(user.credit_score).toBe(950);
    });

    test('信用分历史记录', () => {
      sm.createOrGetUser('USER001');
      
      sm.updateCreditScore('USER001', 5, '按时归还', false);
      sm.updateCreditScore('USER001', -10, '逾期', true);
      
      const user = sm.getUser('USER001');
      expect(user.credit_history.length).toBe(2);
      expect(user.credit_history[0].change).toBe(5);
      expect(user.credit_history[1].change).toBe(-10);
    });
  });

  describe('信用分与借还联动', () => {
    test('按时归还：信用分增加 +5', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      expect(borrowResult.success).toBe(true);
      
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      expect(returnResult.credit_change.change).toBe(5);
      expect(returnResult.credit_change.is_penalty).toBe(false);
      expect(returnResult.user.credit_score).toBe(705);
    });

    test('逾期归还：信用分减少', () => {
      const startTime = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const borrowResult = sm.borrow('ST001', 'USER001', null, startTime);
      
      const returnResult = sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      expect(returnResult.credit_change.is_penalty).toBe(true);
      expect(returnResult.credit_change.change).toBeLessThan(0);
      expect(returnResult.user.credit_score).toBeLessThan(700);
    });

    test('信用分低于400分不能借伞', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'BAD_USER', credit_score: 390 }]);
      
      const result = testSm.borrow('ST001', 'BAD_USER');
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('信用分不足');
    });

    test('信用分400分可以借伞', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'GOOD_USER', credit_score: 400 }]);
      
      const result = testSm.borrow('ST001', 'GOOD_USER');
      
      expect(result.success).toBe(true);
    });
  });
});

describe('押金与借还联动', () => {
  let sm;

  beforeEach(() => {
    sm = new RentalStateMachine();
    const { stations, umbrellas } = createTestFixtures();
    sm.initWithCustomData(stations, umbrellas);
  });

  describe('借伞时押金冻结', () => {
    test('信用分700分以上：免押金', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'EXCELLENT_USER', credit_score: 750 }]);
      
      const result = testSm.borrow('ST001', 'EXCELLENT_USER');
      
      expect(result.deposit.amount).toBe(0);
      expect(result.user.deposit_held).toBe(0);
    });

    test('信用分550-699：冻结49元押金', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'GOOD_USER', credit_score: 600 }]);
      
      const result = testSm.borrow('ST001', 'GOOD_USER');
      
      expect(result.deposit.amount).toBe(49);
      expect(result.user.deposit_held).toBe(49);
    });

    test('信用分低于550：冻结99元押金', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'FAIR_USER', credit_score: 500 }]);
      
      const result = testSm.borrow('ST001', 'FAIR_USER');
      
      expect(result.deposit.amount).toBe(99);
      expect(result.user.deposit_held).toBe(99);
    });

    test('借伞记录包含押金金额', () => {
      const result = sm.borrow('ST001', 'USER001');
      const rental = sm.getRentalById(result.rental.id);
      
      expect(rental.deposit_amount).toBe(0);
      expect(rental.deposit_refunded).toBeNull();
      expect(rental.deposit_penalty).toBeNull();
    });
  });

  describe('归还时押金处理', () => {
    test('按时归还：押金全额退还', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'USER001', credit_score: 500 }]);
      
      const borrowResult = testSm.borrow('ST001', 'USER001');
      expect(borrowResult.user.deposit_held).toBe(99);
      
      const returnResult = testSm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      expect(returnResult.deposit_result.refund_amount).toBe(99);
      expect(returnResult.deposit_result.penalty_amount).toBe(0);
      expect(returnResult.user.deposit_held).toBe(0);
      expect(returnResult.user.wallet_balance).toBe(99);
    });

    test('逾期归还：扣除部分押金', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'USER001', credit_score: 500 }]);
      
      const startTime = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const borrowResult = testSm.borrow('ST001', 'USER001', null, startTime);
      
      const returnResult = testSm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      expect(returnResult.deposit_result.penalty_amount).toBeGreaterThan(0);
      expect(returnResult.deposit_result.refund_amount).toBeLessThan(99);
      expect(returnResult.user.deposit_held).toBe(0);
    });

    test('免押金用户：退还金额为0', () => {
      const { stations, umbrellas } = createTestFixtures();
      const testSm = new RentalStateMachine();
      testSm.initWithCustomData(stations, umbrellas, [{ id: 'USER001', credit_score: 750 }]);
      
      const borrowResult = testSm.borrow('ST001', 'USER001');
      const returnResult = testSm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      expect(returnResult.deposit_result.refund_amount).toBe(0);
      expect(returnResult.deposit_result.penalty_amount).toBe(0);
    });

    test('还伞记录包含押金处理结果', () => {
      const borrowResult = sm.borrow('ST001', 'USER001');
      sm.returnUmbrella(borrowResult.rental.id, 'ST002');
      
      const rental = sm.getRentalById(borrowResult.rental.id);
      expect(rental.deposit_refunded).toBe(0);
      expect(rental.deposit_penalty).toBe(0);
      expect(rental.credit_change).toBe(5);
    });
  });
});

describe('用户信用信息查询', () => {
  let sm;

  beforeEach(() => {
    sm = new RentalStateMachine();
    const { stations, umbrellas } = createTestFixtures();
    sm.initWithCustomData(stations, umbrellas);
  });

  test('getUserCreditInfo 返回完整信用信息', () => {
    const info = sm.getUserCreditInfo('USER001');
    
    expect(info.user).toBeDefined();
    expect(info.user.credit_score).toBe(700);
    expect(info.deposit_info).toBeDefined();
    expect(info.deposit_info.amount).toBe(0);
    expect(info.can_borrow).toBe(true);
    expect(info.has_active_rental).toBe(false);
    expect(info.total_rentals).toBe(0);
    expect(info.overdue_count).toBe(0);
  });

  test('有活跃订单时 can_borrow 为 false', () => {
    sm.borrow('ST001', 'USER001');
    const info = sm.getUserCreditInfo('USER001');
    
    expect(info.can_borrow).toBe(false);
    expect(info.has_active_rental).toBe(true);
    expect(info.active_rental).toBeDefined();
  });

  test('信用分不足时 can_borrow 为 false', () => {
    const { stations, umbrellas } = createTestFixtures();
    const testSm = new RentalStateMachine();
    testSm.initWithCustomData(stations, umbrellas, [{ id: 'BAD_USER', credit_score: 350 }]);
    
    const info = testSm.getUserCreditInfo('BAD_USER');
    expect(info.can_borrow).toBe(false);
  });
});

describe('配置常量', () => {
  test('DEPOSIT_CONFIG 应有正确的值', () => {
    expect(DEPOSIT_CONFIG.BASE_DEPOSIT).toBe(99);
    expect(DEPOSIT_CONFIG.REDUCED_DEPOSIT).toBe(49);
    expect(DEPOSIT_CONFIG.NO_DEPOSIT).toBe(0);
    expect(DEPOSIT_CONFIG.NO_DEPOSIT_MIN_SCORE).toBe(700);
    expect(DEPOSIT_CONFIG.REDUCED_DEPOSIT_MIN_SCORE).toBe(550);
    expect(DEPOSIT_CONFIG.MIN_SCORE_TO_BORROW).toBe(400);
  });

  test('CREDIT_CONFIG 应有正确的值', () => {
    expect(CREDIT_CONFIG.INITIAL_SCORE).toBe(700);
    expect(CREDIT_CONFIG.MAX_SCORE).toBe(950);
    expect(CREDIT_CONFIG.MIN_SCORE).toBe(350);
    expect(CREDIT_CONFIG.SCORE_INCREMENT_NORMAL).toBe(5);
    expect(CREDIT_CONFIG.SCORE_DEDUCTION_OVERDUE_1DAY).toBe(10);
    expect(CREDIT_CONFIG.SCORE_DEDUCTION_OVERDUE_3DAYS).toBe(30);
    expect(CREDIT_CONFIG.SCORE_DEDUCTION_OVERDUE_7DAYS).toBe(50);
  });
});

describe('完整业务流程测试', () => {
  test('信用分提升流程：多次按时归还', () => {
    const { stations, umbrellas } = createTestFixtures();
    const testSm = new RentalStateMachine();
    testSm.initWithCustomData(stations, umbrellas);
    
    for (let i = 0; i < 3; i++) {
      const borrowResult = testSm.borrow('ST001', 'GOOD_USER');
      testSm.returnUmbrella(borrowResult.rental.id, 'ST001');
    }
    
    const user = testSm.getUser('GOOD_USER');
    expect(user.credit_score).toBe(700 + 5 * 3);
    expect(user.total_rentals).toBe(3);
    expect(user.overdue_count).toBe(0);
  });

  test('信用分降低流程：逾期影响', () => {
    const { stations, umbrellas } = createTestFixtures();
    const testSm = new RentalStateMachine();
    testSm.initWithCustomData(stations, umbrellas);
    
    const startTime1 = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const borrowResult1 = testSm.borrow('ST001', 'USER001', null, startTime1);
    testSm.returnUmbrella(borrowResult1.rental.id, 'ST001');
    
    const user = testSm.getUser('USER001');
    expect(user.credit_score).toBeLessThan(700);
    expect(user.overdue_count).toBe(1);
  });

  test('押金等级提升：从全额到减免到免押金', () => {
    const { stations, umbrellas } = createTestFixtures();
    const testSm = new RentalStateMachine();
    testSm.initWithCustomData(stations, umbrellas, []);
    testSm.createOrGetUser('USER001', 540);
    
    let info = testSm.getUserCreditInfo('USER001');
    expect(info.deposit_info.amount).toBe(99);
    
    for (let i = 0; i < 2; i++) {
      const borrowResult = testSm.borrow('ST001', 'USER001');
      testSm.returnUmbrella(borrowResult.rental.id, 'ST001');
    }
    
    info = testSm.getUserCreditInfo('USER001');
    expect(info.user.credit_score).toBe(550);
    expect(info.deposit_info.amount).toBe(49);
    
    for (let i = 0; i < 2; i++) {
      const borrowResult = testSm.borrow('ST001', 'USER001');
      testSm.returnUmbrella(borrowResult.rental.id, 'ST001');
    }
    
    info = testSm.getUserCreditInfo('USER001');
    expect(info.user.credit_score).toBe(560);
    expect(info.deposit_info.amount).toBe(49);
  });
});
