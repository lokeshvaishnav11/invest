const m = require('mongoose');

const model = (name, fields, index) => {
    const s = new m.Schema(fields, {
        timestamps: true
    });

    if (index) {
        s.index(index, { unique: true });
    }

    return m.model(name, s);
};

const integer = {
    type: Number,
    min: 0,
    max: 100000000,
    validate: Number.isSafeInteger
};

module.exports = {

    // USER MODEL

    User: model('User', {

        username: {
            type: String,
            unique: true,
            required: true
        },

        hash: {
            type: String,
            required: true
        },

        referrer: {
            type: m.Schema.Types.ObjectId,
            ref: 'User',
            index: true
        },

        role: {
            type: String,
            enum: ['user', 'admin'],
            default: 'user'
        },

        points: {
            ...integer,
            default: 0
        },
      freeSpins: {
    type: Number,
    default: 0,
    min: 0,
    validate: Number.isSafeInteger
},

lastSpinDay: {
    type: String,
    default: null
},

firstSpinCompleted: {
    type: Boolean,
    default: false
},

freeSpinRewards: {
    type: [Number],
    default: [],
    validate: {
        validator: rewards =>
            rewards.every(n =>
                [5, 10, 15, 13000].includes(n)
            ),
        message: "Invalid spin reward"
    }
}

    }),

    // PLAN MODEL

    Plan: model('Plan', {

        title: {
            type: String,
            required: true
        },

        tier: {
            type: String,
            enum: ['Normal', 'VIP'],
            required: true
        },

        cost: integer,

        reward: integer,

        days: {
            ...integer,
            min: 1,
            max: 365
        },

        active: {
            type: Boolean,
            default: true
        }

    }),

    // ENROLLMENT MODEL

    Enrollment: model('Enrollment', {

        user: m.Schema.Types.ObjectId,

        plan: m.Schema.Types.ObjectId,

        title: String,

        reward: Number,

        days: Number,

        firstDay: String

    }),

    // LEDGER MODEL

    Ledger: model('Ledger', {

        user: m.Schema.Types.ObjectId,

        enrollment: m.Schema.Types.ObjectId,

        day: String,

        points: Number

    }, {
        enrollment: 1,
        day: 1
    })

};

// ACTIVITY MODEL

module.exports.Activity = model('Activity', {

    user: {
        type: m.Schema.Types.ObjectId,
        index: true
    },

    kind: String,

    points: Number,

    day: String

});

// SPIN MODEL

module.exports.Spin = model('Spin', {

    user: m.Schema.Types.ObjectId,

    day: String,

    points: Number

}, {
    user: 1,
    day: 1
});

// RECHARGE SANDBOX MODEL

module.exports.Recharge = model('Recharge', {

    user: {
        type: m.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },

    orderId: {
        type: String,
        required: true,
        unique: true
    },

    amount: {
        ...integer,
        min: 1,
        max: 10000,
        required: true
    },

    method: {
        type: String,
        enum: ['jazzcash', 'easypaisa'],
        required: true
    },

    status: {
        type: String,
        enum: ['pending', 'success', 'failed', 'cancelled'],
        default: 'pending',
        index: true
    },

    sandbox: {
        type: Boolean,
        enum: [true],
        default: true,
        immutable: true
    },

    paidAt: {
        type: Date,
        default: null
    }

});

module.exports.Withdrawal = model("Withdrawal", {

    user: {
        type: m.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true
    },

    orderId: {
        type: String,
        required: true,
        unique: true
    },

    amount: {
        type: Number,
        min: 10000,
        max: 50000,
        validate: Number.isSafeInteger,
        required: true
    },

    method: {
        type: String,
        enum: ["jazzcash", "easypaisa", "bank"],
        required: true
    },

    testAccountId: {
        type: String,
        required: true,
        match: /^TEST-[A-Z0-9-]{1,40}$/
    },

    status: {
        type: String,
        enum: ["pending", "approved", "rejected"],
        default: "pending",
        index: true
    },

    adminRemark: {
        type: String,
        default: ""
    },

    processedBy: {
        type: m.Schema.Types.ObjectId,
        ref: "User"
    },

    processedAt: Date,

    sandbox: {
        type: Boolean,
        enum: [true],
        default: true,
        immutable: true
    }

});