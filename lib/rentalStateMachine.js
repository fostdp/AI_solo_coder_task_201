const OVERDUE_HOURS = 24;

const UMBRELLA_STATES = {
  AVAILABLE: 'available',
  IN_USE: 'in_use'
};

const RENTAL_STATES = {
  ACTIVE: 'active',
  COMPLETED: 'completed'
};

const DEPOSIT_CONFIG = {
  BASE_DEPOSIT: 99,
  REDUCED_DEPOSIT: 49,
  NO_DEPOSIT: 0,
  NO_DEPOSIT_MIN_SCORE: 700,
  REDUCED_DEPOSIT_MIN_SCORE: 550,
  MIN_SCORE_TO_BORROW: 400
};

const CREDIT_CONFIG = {
  INITIAL_SCORE: 700,
  MAX_SCORE: 950,
  MIN_SCORE: 350,
  SCORE_INCREMENT_NORMAL: 5,
  SCORE_DEDUCTION_OVERDUE_1DAY: 10,
  SCORE_DEDUCTION_OVERDUE_3DAYS: 30,
  SCORE_DEDUCTION_OVERDUE_7DAYS: 50
};

class CreditScoreCalculator {
  constructor() {
    this.config = CREDIT_CONFIG;
  }

  calculateReturnCreditChange(isOverdue, overdueHours) {
    if (!isOverdue) {
      return {
        change: this.config.SCORE_INCREMENT_NORMAL,
        reason: '按时归还',
        is_penalty: false
      };
    }

    const overdueDays = overdueHours / 24;

    if (overdueDays <= 1) {
      return {
        change: -this.config.SCORE_DEDUCTION_OVERDUE_1DAY,
        reason: '逾期1天内',
        is_penalty: true,
        overdue_days: Math.ceil(overdueDays)
      };
    } else if (overdueDays <= 3) {
      return {
        change: -this.config.SCORE_DEDUCTION_OVERDUE_3DAYS,
        reason: '逾期3天内',
        is_penalty: true,
        overdue_days: Math.ceil(overdueDays)
      };
    } else {
      return {
        change: -this.config.SCORE_DEDUCTION_OVERDUE_7DAYS,
        reason: '逾期7天内',
        is_penalty: true,
        overdue_days: Math.ceil(overdueDays)
      };
    }
  }
}

class DepositService {
  constructor() {
    this.config = DEPOSIT_CONFIG;
  }

  getRequiredDeposit(creditScore) {
    if (creditScore >= this.config.NO_DEPOSIT_MIN_SCORE) {
      return {
        amount: this.config.NO_DEPOSIT,
        description: '免押金',
        reason: '信用分良好'
      };
    } else if (creditScore >= this.config.REDUCED_DEPOSIT_MIN_SCORE) {
      return {
        amount: this.config.REDUCED_DEPOSIT,
        description: '减免押金',
        reason: '信用分一般'
      };
    } else {
      return {
        amount: this.config.BASE_DEPOSIT,
        description: '全额押金',
        reason: '信用分较低'
      };
    }
  }

  calculateDepositOnReturn(isOverdue, overdueHours, depositAmount) {
    if (!isOverdue) {
      return {
        refund_amount: depositAmount,
        penalty_amount: 0,
        description: '全额退还'
      };
    }

    const overdueDays = overdueHours / 24;
    let penaltyRate = 0;

    if (overdueDays <= 1) {
      penaltyRate = 0.1;
    } else if (overdueDays <= 3) {
      penaltyRate = 0.25;
    } else {
      penaltyRate = 0.5;
    }

    const penaltyAmount = Math.round(depositAmount * penaltyRate);
    const refundAmount = depositAmount - penaltyAmount;

    return {
      refund_amount: refundAmount,
      penalty_amount: penaltyAmount,
      description: `逾期${Math.ceil(overdueDays)}天，扣除${(penaltyRate * 100)}%押金作为违约金`,
      penalty_rate: penaltyRate
    };
  }
}

class RentalStateMachine {
  constructor() {
    this.stations = [];
    this.umbrellas = [];
    this.rentals = [];
    this.users = new Map();
    this.rentalIdCounter = 1;
    this.overdueHours = OVERDUE_HOURS;
    this.creditCalculator = new CreditScoreCalculator();
    this.depositService = new DepositService();
    this.creditConfig = CREDIT_CONFIG;
    this.depositConfig = DEPOSIT_CONFIG;
  }

  init(overdueHours = OVERDUE_HOURS) {
    this.overdueHours = overdueHours;
    this.stations = [
      { id: 'ST001', name: '地铁站A口', address: '中心广场地铁站A出口', latitude: 39.9042, longitude: 116.4074, capacity: 20, created_at: new Date().toISOString() },
      { id: 'ST002', name: '购物中心东', address: '万达广场东入口', latitude: 39.9052, longitude: 116.4084, capacity: 15, created_at: new Date().toISOString() },
      { id: 'ST003', name: '公园南门', address: '中山公园南门', latitude: 39.9032, longitude: 116.4064, capacity: 25, created_at: new Date().toISOString() },
      { id: 'ST004', name: '办公楼大厅', address: '创新大厦一层大厅', latitude: 39.9062, longitude: 116.4094, capacity: 10, created_at: new Date().toISOString() },
      { id: 'ST005', name: '公交总站', address: '东区公交总站', latitude: 39.9022, longitude: 116.4054, capacity: 18, created_at: new Date().toISOString() }
    ];

    this.umbrellas = [];
    this.stations.forEach(s => {
      const count = Math.floor(Math.random() * (s.capacity - 5)) + 5;
      for (let i = 0; i < count; i++) {
        this.umbrellas.push({
          id: `UM${s.id}${String(i + 1).padStart(3, '0')}`,
          station_id: s.id,
          status: UMBRELLA_STATES.AVAILABLE,
          created_at: new Date().toISOString()
        });
      }
    });

    this.rentals = [];
    this.users = new Map();
    this.rentalIdCounter = 1;
  }

  initWithCustomData(customStations, customUmbrellas, customUsersOrOverdueHours = [], overdueHours = OVERDUE_HOURS) {
    let actualUsers = [];
    let actualOverdueHours = overdueHours;

    if (typeof customUsersOrOverdueHours === 'number') {
      actualOverdueHours = customUsersOrOverdueHours;
    } else if (Array.isArray(customUsersOrOverdueHours)) {
      actualUsers = customUsersOrOverdueHours;
    }

    this.overdueHours = actualOverdueHours;
    this.stations = customStations || [];
    this.umbrellas = customUmbrellas || [];
    this.rentals = [];
    this.users = new Map();
    this.rentalIdCounter = 1;

    actualUsers.forEach(user => {
      this.users.set(user.id, this.createOrGetUser(user.id, user.credit_score));
    });
  }

  createOrGetUser(userId, initialScore = null) {
    if (this.users.has(userId)) {
      return this.users.get(userId);
    }

    const user = {
      id: userId,
      credit_score: initialScore !== null ? initialScore : this.creditConfig.INITIAL_SCORE,
      wallet_balance: 0,
      deposit_held: 0,
      created_at: new Date().toISOString(),
      credit_history: [],
      total_rentals: 0,
      overdue_count: 0
    };
    this.users.set(userId, user);
    return user;
  }

  getUser(userId) {
    return this.users.get(userId) || null;
  }

  getOrCreateUser(userId) {
    return this.createOrGetUser(userId);
  }

  updateCreditScore(userId, change, reason, isPenalty = false, details = {}) {
    const user = this.getOrCreateUser(userId);
    const oldScore = user.credit_score;
    const newScore = Math.max(
      this.creditConfig.MIN_SCORE,
      Math.min(this.creditConfig.MAX_SCORE, oldScore + change)
    );

    user.credit_score = newScore;

    user.credit_history.push({
      timestamp: new Date().toISOString(),
      score_before: oldScore,
      score_after: newScore,
      change,
      reason,
      is_penalty: isPenalty,
      ...details
    });

    if (isPenalty) {
      user.overdue_count++;
    } else {
      user.total_rentals++;
    }

    return {
      user,
      old_score: oldScore,
      new_score: newScore
    };
  }

  canBorrow(stationId, userId, umbrellaId = null) {
    const result = {
      canBorrow: false,
      errors: [],
      umbrella: null,
      deposit: null,
      user: null
    };

    if (!stationId || !userId) {
      result.errors.push('缺少必要参数');
      return result;
    }

    const user = this.getOrCreateUser(userId);
    result.user = user;

    if (user.credit_score < this.depositConfig.MIN_SCORE_TO_BORROW) {
      result.errors.push(`信用分不足，无法借伞（当前${user.credit_score}分，需${this.depositConfig.MIN_SCORE_TO_BORROW}分以上）`);
      return result;
    }

    const activeRental = this.getActiveRentalForUser(userId);
    if (activeRental) {
      result.errors.push('您还有未归还的雨伞');
      return result;
    }

    const station = this.getStationById(stationId);
    if (!station) {
      result.errors.push('伞桩不存在');
      return result;
    }

    let umbrella;
    if (umbrellaId) {
      umbrella = this.umbrellas.find(u => 
        u.id === umbrellaId && 
        u.station_id === stationId && 
        u.status === UMBRELLA_STATES.AVAILABLE
      );
      if (!umbrella) {
        result.errors.push('该雨伞不可用或不存在');
        return result;
      }
    } else {
      umbrella = this.umbrellas.find(u => 
        u.station_id === stationId && 
        u.status === UMBRELLA_STATES.AVAILABLE
      );
      if (!umbrella) {
        result.errors.push('该伞桩暂无可用雨伞');
        return result;
      }
    }

    const umbrellaInUse = this.rentals.find(r => 
      r.umbrella_id === umbrella.id && 
      r.status === RENTAL_STATES.ACTIVE
    );
    if (umbrellaInUse) {
      result.errors.push('该雨伞已被借出');
      return result;
    }

    const depositInfo = this.depositService.getRequiredDeposit(user.credit_score);
    result.deposit = depositInfo;

    result.canBorrow = true;
    result.umbrella = umbrella;
    return result;
  }

  borrow(stationId, userId, umbrellaId = null, startTime = null) {
    const checkResult = this.canBorrow(stationId, userId, umbrellaId);
    
    if (!checkResult.canBorrow) {
      return {
        success: false,
        error: checkResult.errors[0],
        errors: checkResult.errors
      };
    }

    const { umbrella, user, deposit } = checkResult;

    umbrella.station_id = null;
    umbrella.status = UMBRELLA_STATES.IN_USE;

    const rental = {
      id: this.rentalIdCounter++,
      umbrella_id: umbrella.id,
      user_id: userId,
      station_from: stationId,
      station_to: null,
      start_time: startTime || new Date().toISOString(),
      end_time: null,
      status: RENTAL_STATES.ACTIVE,
      deposit_amount: deposit.amount,
      deposit_refunded: null,
      deposit_penalty: null,
      credit_change: null
    };
    this.rentals.push(rental);

    if (deposit.amount > 0) {
      user.deposit_held += deposit.amount;
    }

    return {
      success: true,
      rental: rental,
      umbrella: umbrella,
      user: user,
      deposit: deposit
    };
  }

  canReturn(rentalId, stationId) {
    const result = {
      canReturn: false,
      errors: [],
      rental: null,
      station: null,
      umbrella: null,
      user: null,
      is_overdue: false,
      overdue_info: null
    };

    if (!stationId) {
      result.errors.push('缺少归还伞桩ID');
      return result;
    }

    const rental = this.rentals.find(r => r.id === rentalId && r.status === RENTAL_STATES.ACTIVE);
    if (!rental) {
      result.errors.push('借还记录不存在或已归还');
      return result;
    }

    const user = this.getUser(rental.user_id);
    if (!user) {
      result.errors.push('用户不存在');
      return result;
    }

    const station = this.getStationById(stationId);
    if (!station) {
      result.errors.push('目标伞桩不存在');
      return result;
    }

    const availableUmbrellas = this.umbrellas.filter(u => 
      u.station_id === stationId && 
      u.status === UMBRELLA_STATES.AVAILABLE
    ).length;
    const availableSlots = station.capacity - availableUmbrellas;
    
    if (availableSlots <= 0) {
      result.errors.push('目标伞桩容量已满');
      return result;
    }

    const umbrella = this.umbrellas.find(u => u.id === rental.umbrella_id);
    if (!umbrella || umbrella.status !== UMBRELLA_STATES.IN_USE) {
      result.errors.push('雨伞状态异常，无法归还');
      return result;
    }

    const now = new Date();
    const overdueInfo = this.getOverdueInfo(rental.start_time, now.toISOString());
    
    result.canReturn = true;
    result.rental = rental;
    result.station = station;
    result.umbrella = umbrella;
    result.user = user;
    result.availableSlots = availableSlots;
    result.is_overdue = overdueInfo.is_overdue;
    result.overdue_info = overdueInfo;
    return result;
  }

  returnUmbrella(rentalId, stationId, endTime = null) {
    const checkResult = this.canReturn(rentalId, stationId);
    
    if (!checkResult.canReturn) {
      return {
        success: false,
        error: checkResult.errors[0],
        errors: checkResult.errors
      };
    }

    const { rental, station, umbrella, user, is_overdue, overdue_info } = checkResult;

    rental.station_to = stationId;
    rental.end_time = endTime || new Date().toISOString();
    rental.status = RENTAL_STATES.COMPLETED;

    umbrella.station_id = stationId;
    umbrella.status = UMBRELLA_STATES.AVAILABLE;

    const finalCount = this.umbrellas.filter(u => 
      u.station_id === stationId && 
      u.status === UMBRELLA_STATES.AVAILABLE
    ).length;

    const creditChange = this.creditCalculator.calculateReturnCreditChange(
      is_overdue,
      overdue_info.overdue_hours
    );

    const creditResult = this.updateCreditScore(
      rental.user_id,
      creditChange.change,
      creditChange.reason,
      creditChange.is_penalty,
      { rental_id: rental.id }
    );

    rental.credit_change = creditChange.change;

    const depositResult = this.depositService.calculateDepositOnReturn(
      is_overdue,
      overdue_info.overdue_hours,
      rental.deposit_amount
    );

    rental.deposit_refunded = depositResult.refund_amount;
    rental.deposit_penalty = depositResult.penalty_amount;

    if (rental.deposit_amount > 0) {
      user.deposit_held -= rental.deposit_amount;
      user.wallet_balance += depositResult.refund_amount;
    }

    return {
      success: true,
      rental: rental,
      umbrella: umbrella,
      user: creditResult.user,
      credit_change: {
        before: creditResult.old_score,
        after: creditResult.new_score,
        change: creditChange.change,
        reason: creditChange.reason,
        is_penalty: creditChange.is_penalty
      },
      deposit_result: depositResult,
      station_status: {
        capacity: station.capacity,
        current: finalCount,
        available_slots: station.capacity - finalCount
      }
    };
  }

  isOverdue(startTime, currentTime = null) {
    const start = new Date(startTime);
    const now = currentTime ? new Date(currentTime) : new Date();
    const diffHours = (now - start) / (1000 * 60 * 60);
    return diffHours > this.overdueHours;
  }

  getOverdueInfo(startTime, currentTime = null) {
    const start = new Date(startTime);
    const now = currentTime ? new Date(currentTime) : new Date();
    const diffMs = now - start;
    const diffHours = diffMs / (1000 * 60 * 60);
    const diffDays = Math.floor(diffHours / 24);
    
    return {
      is_overdue: diffHours > this.overdueHours,
      hours_used: Math.floor(diffHours),
      days_overdue: diffDays,
      overdue_hours: Math.max(0, Math.floor(diffHours - this.overdueHours))
    };
  }

  getOverdueRentals(currentTime = null) {
    return this.rentals
      .filter(r => r.status === RENTAL_STATES.ACTIVE && this.isOverdue(r.start_time, currentTime))
      .map(r => {
        const user = this.getUser(r.user_id);
        return {
          ...r,
          user_credit_score: user ? user.credit_score : null,
          overdue_info: this.getOverdueInfo(r.start_time, currentTime)
        };
      });
  }

  getStationsWithCounts() {
    return this.stations.map(s => ({
      ...s,
      available_umbrellas: this.umbrellas.filter(u => u.station_id === s.id && u.status === UMBRELLA_STATES.AVAILABLE).length,
      in_use_umbrellas: this.rentals.filter(r => r.station_from === s.id && r.status === RENTAL_STATES.ACTIVE).length
    }));
  }

  getStationById(id) {
    return this.stations.find(s => s.id === id);
  }

  getAvailableUmbrellasAtStation(stationId) {
    return this.umbrellas.filter(u => u.station_id === stationId && u.status === UMBRELLA_STATES.AVAILABLE);
  }

  getUmbrellaById(id) {
    return this.umbrellas.find(u => u.id === id);
  }

  getRentalById(id) {
    return this.rentals.find(r => r.id === id);
  }

  getActiveRentalForUser(userId) {
    return this.rentals.find(r => r.user_id === userId && r.status === RENTAL_STATES.ACTIVE);
  }

  getRentalsByUser(userId) {
    return this.rentals
      .filter(r => r.user_id === userId)
      .sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
  }

  getUserCreditInfo(userId) {
    const user = this.getOrCreateUser(userId);
    const depositInfo = this.depositService.getRequiredDeposit(user.credit_score);
    const activeRental = this.getActiveRentalForUser(userId);
    const rentals = this.getRentalsByUser(userId);
    const overdueRentals = activeRental && this.isOverdue(activeRental.start_time) ? [activeRental] : [];

    return {
      user: user,
      deposit_info: depositInfo,
      can_borrow: user.credit_score >= this.depositConfig.MIN_SCORE_TO_BORROW && !activeRental,
      has_active_rental: !!activeRental,
      active_rental: activeRental,
      total_rentals: user.total_rentals,
      overdue_count: user.overdue_count,
      recent_history: rentals.slice(0, 5)
    };
  }
}

module.exports = {
  RentalStateMachine,
  UMBRELLA_STATES,
  RENTAL_STATES,
  OVERDUE_HOURS,
  DEPOSIT_CONFIG,
  CREDIT_CONFIG,
  DepositService,
  CreditScoreCalculator
};
