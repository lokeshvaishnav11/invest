
require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cron = require("node-cron");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const axios = require("axios");
const querystring = require("querystring")

const {
    User,
    Plan,
    Enrollment,
    Ledger,
    Activity,
    Spin,
    Recharge,
    Withdrawal
} = require('./models');

const app = express();

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const TIMEZONE = "Asia/Karachi";

if (!JWT_SECRET || JWT_SECRET.length < 32) {
    throw new Error(
        "Set JWT_SECRET to at least 32 characters"
    );
}


// ==================================================
// MIDDLEWARE
// ==================================================

app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({
    extended: false,
    limit: "20kb"
}));

app.use(express.static("public"));


// ==================================================
// API ALIASES
// ==================================================

app.use((req, res, next) => {

    const aliases = {
        "/api/auth/register": "/api/register",
        "/api/auth/login": "/api/login",
        "/api/dashboard": "/api/me"
    };

    if (aliases[req.url]) {
        req.url = aliases[req.url];
    }

    next();
});


// ==================================================
// ASYNC ERROR HANDLER
// ==================================================

const wrap = (fn) => {
    return (req, res, next) => {
        Promise.resolve(
            fn(req, res, next)
        ).catch(next);
    };
};


// ==================================================
// USER AUTHENTICATION
// ==================================================

const auth = wrap(async (req, res, next) => {

    let userId;

    try {

        const token = (
            req.headers.authorization || ""
        ).replace(/^Bearer /, "");

        const decoded = jwt.verify(
            token,
            JWT_SECRET
        );

        userId = decoded.sub;

    } catch (error) {

        return res.sendStatus(401);
    }

    req.user = await User.findById(userId);

    if (!req.user) {
        return res.sendStatus(401);
    }

    next();
});


// ==================================================
// ADMIN AUTHENTICATION
// ==================================================

const admin = (req, res, next) => {

    if (req.user.role !== "admin") {
        return res.sendStatus(403);
    }

    next();
};


// ==================================================
// RATE LIMIT
// ==================================================

const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30000
});


// ==================================================
// DATE HELPERS - PAKISTAN TIMEZONE
// ==================================================

const day = () => {

    return new Intl.DateTimeFormat("en-CA", {
        timeZone: TIMEZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
};


const plus = (date, days) => {

    const newDate = new Date(
        date + "T00:00:00Z"
    );

    newDate.setUTCDate(
        newDate.getUTCDate() + days
    );

    return newDate.toISOString().slice(0, 10);
};


// ==================================================
// 1. USER REGISTER
// ==================================================

app.post(
    "/api/register",
    loginLimit,
    wrap(async (req, res) => {

        const { username, password } = req.body;

        // if (
        //     typeof username !== "string" ||
        //     !/^[a-zA-Z0-9_]{3,30}$/.test(username) ||
        //     typeof password !== "string" ||
        //     password.length < 8 ||
        //     Buffer.byteLength(password) > 72
        // ) {
        //     return res.status(400).json({
        //         error: "Invalid username or password"
        //     });
        // }

        let referrer = null;

        if (req.body.referral) {

            referrer = await User.findOne({
                username: String(
                    req.body.referral
                ).toLowerCase(),

                role: "user"
            });

            if (!referrer) {
                return res.status(400).json({
                    error: "Invalid referral"
                });
            }
        }

        const passwordHash = await bcrypt.hash(
            password,
            12
        );

        await User.create({
            username: username.toLowerCase(),
            hash: passwordHash,
            referrer: referrer
                ? referrer.id
                : undefined
        });

        res.json({
            ok: true
        });
    })
);


// ==================================================
// 2. USER LOGIN
// ==================================================

app.post(
    "/api/login",
    loginLimit,
    wrap(async (req, res) => {

        const username = String(
            req.body.username || ""
        ).toLowerCase();

        const password = String(
            req.body.password || ""
        );

        const user = await User.findOne({
            username
        });

        if (
            !user ||
            !await bcrypt.compare(password, user.hash)
        ) {
            return res.status(401).json({
                error: "Invalid credentials"
            });
        }

        const token = jwt.sign(
            { sub: user.id },
            JWT_SECRET,
            { expiresIn: "8h" }
        );

        res.json({
            token,
            role: user.role
        });
    })
);


// ==================================================
// 3. USER PROFILE / DASHBOARD
// ==================================================

app.get("/api/me", auth, (req, res) => {

    res.json({
        username: req.user.username,
        points: req.user.points,
        role: req.user.role
    });
});


// ==================================================
// 4. USER PLAN LIST
// ==================================================

app.get(
    "/api/plans",
    auth,
    wrap(async (req, res) => {

        const plans = await Plan.find({
            active: true
        });

        res.json(plans);
    })
);


// ==================================================
// 5. ADMIN PLAN LIST
// ==================================================

app.get(
    "/api/admin/plans",
    auth,
    admin,
    wrap(async (req, res) => {

        const plans = await Plan.find();

        res.json(plans);
    })
);


// ==================================================
// PLAN DATA HELPER
// ==================================================

const planData = (body) => {

    return {
        title: String(body.title || "").trim(),
        tier: body.tier,
        cost: Number(body.cost),
        reward: Number(body.reward),
        days: Number(body.days)
    };
};


// ==================================================
// 6. ADMIN CREATE PLAN
// ==================================================

app.post(
    "/api/admin/plans",
    auth,
    admin,
    wrap(async (req, res) => {

        const plan = await Plan.create(
            planData(req.body)
        );

        res.json(plan);
    })
);


// ==================================================
// 7. ADMIN UPDATE PLAN
// ==================================================

app.put(
    "/api/admin/plans/:id",
    auth,
    admin,
    wrap(async (req, res) => {

        const plan = await Plan.findByIdAndUpdate(
            req.params.id,
            planData(req.body),
            {
                new: true,
                runValidators: true
            }
        );

        res.status(plan ? 200 : 404).json(plan);
    })
);


// ==================================================
// 8. ADMIN ARCHIVE PLAN
// ==================================================

app.delete(
    "/api/admin/plans/:id",
    auth,
    admin,
    wrap(async (req, res) => {

        await Plan.findByIdAndUpdate(
            req.params.id,
            {
                active: false
            }
        );

        res.json({
            ok: true
        });
    })
);


// ==================================================
// 9. USER BUY DEMO PLAN
// ==================================================

app.post(
    [
        "/api/enroll/:id",
        "/api/plans/buy"
    ],
    auth,
    wrap(async (req, res) => {

        const planId =
            req.params.id || req.body.planId;

        let freeSpins = 0;

        await mongoose.connection.transaction(
            async (session) => {

                const plan = await Plan.findOne({
                    _id: planId,
                    active: true
                }).session(session);

                if (!plan) {
                    throw new Error("Plan unavailable");
                }

                // Generate five virtual-point rewards
                const rewards = generateFreeSpinRewards();

                const user = await User.findOneAndUpdate(
                    {
                        _id: req.user.id,
                        points: {
                            $gte: plan.cost
                        }
                    },
                    {
                        $inc: {
                            points: -plan.cost,
                            freeSpins: 5
                        },

                        $push: {
                            freeSpinRewards: {
                                $each: rewards
                            }
                        }
                    },
                    {
                        session,
                        new: true
                    }
                );

                if (!user) {

                    throw new Error(
                        "Not enough demo points"
                    );

                }

                await Enrollment.create(
                    [
                        {
                            user: user.id,
                            plan: plan.id,
                            title: plan.title,
                            reward: plan.reward,
                            days: plan.days,
                            firstDay: plus(day(), 1)
                        }
                    ],
                    { session }
                );

                freeSpins = Number(
                    user.freeSpins || 0
                );

            }
        );

        res.json({

            ok: true,

            freeSpinsAdded: 5,

            freeSpins,

            message:
                "Plan purchased successfully! You received 5 extra free spins."

        });

    })
);

// ==================================================
// 10. USER PLAN AND REWARD HISTORY
// ==================================================

app.get(
    "/api/history",
    auth,
    wrap(async (req, res) => {

        const plans = await Enrollment.find({
            user: req.user.id
        });

        const rewards = await Ledger.find({
            user: req.user.id
        })
            .sort({ day: -1 })
            .limit(100);

        res.json({
            plans,
            rewards
        });
    })
);


// ==================================================
// 11. DAILY VIRTUAL REWARD PROCESSING
// ==================================================

async function rewards() {

    const today = day();

    const enrollments = Enrollment.find({
        firstDay: {
            $lte: today
        }
    }).cursor();

    for await (const enrollment of enrollments) {

        for (
            let i = 0;
            i < enrollment.days;
            i++
        ) {

            const rewardDay = plus(
                enrollment.firstDay,
                i
            );

            if (rewardDay > today) {
                break;
            }

            try {

                await mongoose.connection.transaction(
                    async (session) => {

                        const alreadyCredited =
                            await Ledger.exists({
                                enrollment: enrollment.id,
                                day: rewardDay
                            }).session(session);

                        if (alreadyCredited) {
                            return;
                        }

                        await Ledger.create(
                            [
                                {
                                    user: enrollment.user,
                                    enrollment: enrollment.id,
                                    day: rewardDay,
                                    points: enrollment.reward
                                }
                            ],
                            { session }
                        );

                        await User.updateOne(
                            {
                                _id: enrollment.user
                            },
                            {
                                $inc: {
                                    points: enrollment.reward
                                }
                            },
                            { session }
                        );
                    }
                );

            } catch (error) {

                if (error.code !== 11000) {
                    console.error(error.message);
                }
            }
        }
    }
}


// ==================================================
// 12. USER REFERRAL LIST
// ==================================================

app.get(
    "/api/referrals",
    auth,
    wrap(async (req, res) => {

        const referrals = await User.find({
            referrer: req.user.id
        }).select("username createdAt -_id");

        res.json(referrals);
    })
);


// ==================================================
// 13. USER REFERRAL COUNT
// ==================================================

app.get(
    "/api/referrals/count",
    auth,
    wrap(async (req, res) => {

        const count = await User.countDocuments({
            referrer: req.user.id
        });

        res.json({
            count
        });
    })
);


function generateFreeSpinRewards() {

    const normalPrizes = [5, 10, 15];

    const rewards = [13000];

    // Four normal rewards
    for (let i = 0; i < 4; i++) {

        rewards.push(
            normalPrizes[
                crypto.randomInt(normalPrizes.length)
            ]
        );

    }

    // Randomly shuffle all five rewards
    for (let i = rewards.length - 1; i > 0; i--) {

        const j = crypto.randomInt(i + 1);

        [rewards[i], rewards[j]] =
            [rewards[j], rewards[i]];

    }

    return rewards;
}

// ==================================================
// 14. ADMIN LOGIN
// ==================================================

app.post(
    "/api/admin/login",
    loginLimit,
    wrap(async (req, res) => {

        const username = String(
            req.body.username || ""
        ).toLowerCase();

        const password = String(
            req.body.password || ""
        );

        const user = await User.findOne({
            username,
            role: "admin"
        });

        if (
            !user ||
            !await bcrypt.compare(password, user.hash)
        ) {
            return res.sendStatus(401);
        }

        const token = jwt.sign(
            { sub: user.id },
            JWT_SECRET,
            { expiresIn: "8h" }
        );

        res.json({
            token,
            role: user.role
        });
    })
);


// ==================================================
// 15. DEMO DEPOSIT AND WITHDRAWAL
// ==================================================

for (const kind of ["deposit", "withdraw"]) {

    app.post(
        "/api/" + kind,
        auth,

        rateLimit({
            windowMs: 60 * 1000,
            limit: 10
        }),

        wrap(async (req, res) => {

            const amount = Number(req.body.amount);

            if (
                !Number.isSafeInteger(amount) ||
                amount < 1 ||
                amount > 10000
            ) {
                return res.status(400).json({
                    error: "Enter 1–10000 demo points"
                });
            }

            const delta = kind === "deposit"
                ? amount
                : -amount;

            await mongoose.connection.transaction(
                async (session) => {

                    const user =
                        await User.findOneAndUpdate(
                            {
                                _id: req.user.id,

                                points: kind === "withdraw"
                                    ? { $gte: amount }
                                    : {
                                        $lte: 100000000 - amount
                                    }
                            },
                            {
                                $inc: {
                                    points: delta
                                }
                            },
                            { session }
                        );

                    if (!user) {
                        throw new Error(
                            "Insufficient points or balance limit"
                        );
                    }

                    await Activity.create(
                        [
                            {
                                user: user.id,
                                kind,
                                points: delta,
                                day: day()
                            }
                        ],
                        { session }
                    );
                }
            );

            res.json({
                ok: true
            });
        })
    );
}


// ==================================================
// 16. SPIN API
// ==================================================
app.post(
    "/api/spin",
    auth,
    wrap(async (req, res) => {

        const userId = req.user.id;

        const today = day();

        let response;

        await mongoose.connection.transaction(
            async (session) => {

                const user = await User.findById(
                    userId
                )
                    .select("+freeSpinRewards")
                    .session(session);

                if (!user) {

                    throw new Error("User not found");

                }

                let freeSpins = Number(
                    user.freeSpins || 0
                );

                // Check daily spin availability
                const dailyAvailable =
                    user.lastSpinDay !== today;

                if (!dailyAvailable && freeSpins <= 0) {

                    const error = new Error(
                        "No spins available. Come back tomorrow."
                    );

                    error.status = 409;

                    throw error;

                }

                // Check previous spin history
                const previousSpin = user.firstSpinCompleted
                    ? true
                    : await Activity.exists({
                        user: userId,
                        kind: "spin"
                    }).session(session);

                const isFirstSpin = !previousSpin;

                let points = 0;

                let spinType = "daily";


                // ==============================
                // DAILY SPIN
                // ==============================

                if (dailyAvailable) {

                    const prizes = isFirstSpin

                        ? [200, 250, 300]

                        : [5, 10, 20, 50];

                    points = prizes[
                        crypto.randomInt(prizes.length)
                    ];

                    user.lastSpinDay = today;

                    spinType = "daily";

                }


                // ==============================
                // EXTRA FREE SPIN
                // ==============================

                else {

                    spinType = "free";

                    if (
                        !user.freeSpinRewards ||
                        user.freeSpinRewards.length !== freeSpins
                    ) {

                        const error = new Error(
                            "Extra spin rewards require synchronization."
                        );

                        error.status = 409;

                        throw error;

                    }

                    points = user.freeSpinRewards.shift();

                    freeSpins -= 1;

                }


                // ==============================
                // UPDATE USER
                // ==============================

                user.freeSpins = freeSpins;

                user.firstSpinCompleted = true;

                user.points += points;

                await user.save({ session });


                // ==============================
                // SAVE ACTIVITY
                // ==============================

                await Activity.create(
                    [
                        {
                            user: userId,
                            kind: "spin",
                            points,
                            day: today
                        }
                    ],
                    { session }
                );


                // ==============================
                // API RESPONSE
                // ==============================

                response = {

                    success: true,

                    userId,

                    points,

                    spinType,

                    isJackpot:
                        spinType === "free" &&
                        points === 13000,

                    isFirstSpin:
                        spinType === "daily" &&
                        isFirstSpin,

                    day: today,

                    freeSpins,

                    dailySpinUsed: true,

                    availableSpins: freeSpins,

                    canSpin: freeSpins > 0

                };

            }
        );

        res.json(response);

    })
);



app.get(
    "/api/spin/status",
    auth,
    wrap(async (req, res) => {

        const today = day();

        const user = await User.findById(
            req.user.id
        );

        if (!user) {

            return res.status(404).json({
                error: "User not found"
            });

        }

        const freeSpins = Number(
            user.freeSpins || 0
        );

        const dailySpinUsed =
            user.lastSpinDay === today;

        const availableSpins =
            freeSpins + (dailySpinUsed ? 0 : 1);

        const previousSpin = user.firstSpinCompleted
            ? true
            : await Activity.exists({
                user: user.id,
                kind: "spin"
            });

        res.json({
            day: today,
            freeSpins,
            dailySpinUsed,
            availableSpins,
            isFirstSpin: !previousSpin,
            canSpin: availableSpins > 0
        });

    })
);

// ==================================================
// 17. TRANSACTION HISTORY
// ==================================================

app.get(
    "/api/transactions",
    auth,
    wrap(async (req, res) => {

        const transactions = await Activity.find({
            user: req.user.id
        })
            .sort({ createdAt: -1 })
            .limit(100);

        res.json(transactions);
    })
);


// ==================================================
// 18. ADMIN USER LIST
// ==================================================

// app.get(
//     "/api/admin/users",
//     auth,
//     admin,
//     wrap(async (req, res) => {

//         const users = await User.find({
//             role: "user"
//         })
//             .select("username points createdAt")
//             .limit(200);

//         res.json(users);
//     })
// );

// app.get("/api/admin/users", auth, admin, wrap(async (req, res) => {
//     const users = await User.find({ role: "user" })
//         .select("_id username points createdAt")
//         .sort({ createdAt: -1 })
//         .limit(1000)
//         .lean();

//     res.json(users);
// }));

app.get("/api/admin/users", auth, admin, wrap(async (req, res) => {
    const limit = 50;

    const requestedPage = Math.max(
        1, parseInt(req.query.page, 10) || 1
    );

    const filter = { role: "user" };

    const search = String(req.query.search || "")
        .trim()
        .slice(0, 80);

    if (search) {
        const escaped = search.replace(
            /[.*+?^${}()|[\]\\]/g, "\\$&"
        );

        filter.$or = [
            {
                username: {
                    $regex: escaped,
                    $options: "i"
                }
            }
        ];

        if (/^[a-f0-9]{24}$/i.test(search)) {
            filter.$or.push({ _id: search });
        }
    }

    const total = await User.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, totalPages);

    const users = await User.find(filter)
        .select("_id username points createdAt")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();

    res.json({
        users,
        pagination: {
            page,
            limit,
            total,
            totalPages
        }
    });
}));


app.get(
    "/api/admin/users/:id",
    auth,
    admin,
    wrap(async (req, res) => {

        const userId = req.params.id;

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                error: "Invalid user ID"
            });
        }

        const user = await User.findOne({
            _id: userId,
            role: "user"
        })
        .select("_id username points createdAt referrer")
        .populate("referrer", "username")
        .lean();

        if (!user) {
            return res.status(404).json({
                error: "User not found"
            });
        }

        const filter = {
            user: user._id
        };

        const [
            planCount,
            rewards,
            referralCount,
            spinCount
        ] = await Promise.all([

            Enrollment.countDocuments(filter),

            Ledger.aggregate([
                {
                    $match: filter
                },
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$points" }
                    }
                }
            ]),

            User.countDocuments({
                referrer: user._id,
                role: "user"
            }),

            Spin.countDocuments(filter)

        ]);

        res.json({
            user,
            stats: {
                currentPoints: user.points,
                planCount,
                rewardTotal: rewards[0]?.total || 0,
                referralCount,
                spinCount
            }
        });
    })
);


app.get(
    "/api/admin/users/:id/history",
    auth,
    admin,
    wrap(async (req, res) => {

        const userId = req.params.id;
        const tab = String(req.query.tab || "plans");
        const limit = 50;

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                error: "Invalid user ID"
            });
        }

        const userExists = await User.exists({
            _id: userId,
            role: "user"
        });

        if (!userExists) {
            return res.status(404).json({
                error: "User not found"
            });
        }

        const configs = {

            plans: {
                model: Enrollment,
                filter: { user: userId },
                fields: "title reward days firstDay createdAt"
            },

            rewards: {
                model: Ledger,
                filter: { user: userId },
                fields: "enrollment day points createdAt"
            },

            activity: {
                model: Activity,
                filter: { user: userId },
                fields: "kind points day createdAt"
            },

            spin: {
                model: Spin,
                filter: { user: userId },
                fields: "day points createdAt"
            },

            referrals: {
                model: User,
                filter: {
                    referrer: userId,
                    role: "user"
                },
                fields: "username createdAt"
            },

            recharges: {
                model: Recharge,
                filter: {
                    user: userId,
                    sandbox: true,
                    // orderId: /^TEST-/
                },
                fields: "orderId amount method status createdAt paidAt"
            },

            withdrawals: {
                model: Withdrawal,
                filter: {
                    user: userId,
                    sandbox: true,
                    orderId: /^WD-TEST-/
                },
                fields: "orderId amount method status createdAt processedAt"
            }

        };

        if (!Object.hasOwn(configs, tab)) {
            return res.status(400).json({
                error: "Invalid history tab"
            });
        }

        const config = configs[tab];

        const requestedPage = Math.max(
            1,
            parseInt(req.query.page, 10) || 1
        );

        const total = await config.model.countDocuments(
            config.filter
        );

        const totalPages = Math.max(
            1,
            Math.ceil(total / limit)
        );

        const page = Math.min(
            requestedPage,
            totalPages
        );

        const records = await config.model
            .find(config.filter)
            .select(config.fields)
            .sort({
                createdAt: -1,
                _id: -1
            })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        res.json({
            tab,
            records,
            pagination: {
                page,
                limit,
                total,
                totalPages
            }
        });

    })
);


// function auditReport(Model, fields) {
//     return wrap(async (req, res) => {

//         const limit = 50;
//         const filter = {};

//         const total = await Model.countDocuments(filter);

//         const totalPages = Math.max(
//             1, Math.ceil(total / limit)
//         );

//         const page = Math.min(
//             totalPages,
//             Math.max(1, parseInt(req.query.page, 10) || 1)
//         );

//         const records = await Model.find(filter)
//             .select(fields)
//             .sort({ createdAt: -1, _id: -1 })
//             .skip((page - 1) * limit)
//             .limit(limit)
//             .lean();

//         res.json({
//             records,
//             pagination: {
//                 page,
//                 limit,
//                 total,
//                 totalPages
//             }
//         });
//     });
// }

// app.get(
//     "/api/admin/audit/deposits",
//     auth,
//     admin,
//     auditReport(
//         Recharge,
//         "orderId amount method status createdAt paidAt"
//     )
// );

// app.get(
//     "/api/admin/audit/withdrawals",
//     auth,
//     admin,
//     auditReport(
//         Withdrawal,
//         "orderId amount method status createdAt processedAt"
//     )
// );

// ==================================================
// SANDBOX PAYMENT CONFIGURATION
// ==================================================



function auditReport(Model, fields) {
    return wrap(async (req, res) => {

        const limit = 50;
        const filter = {};

        const allowedStatuses = [
            "pending",
            "success",
            "failed",
            "cancelled",
            "approved",
            "rejected"
        ];

        const status = String(req.query.status || "");

        if (allowedStatuses.includes(status)) {
            filter.status = status;
        }

        const total = await Model.countDocuments(filter);

        const totalPages = Math.max(
            1,
            Math.ceil(total / limit)
        );

        const page = Math.min(
            totalPages,
            Math.max(1, parseInt(req.query.page, 10) || 1)
        );

        const records = await Model.find(filter)
            .select(fields)
            .sort({ createdAt: -1, _id: -1 })
            .populate("user", "username")   // NEW
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        res.json({
            records,
            pagination: {
                page,
                limit,
                total,
                totalPages
            }
        });

    });
}


// DEPOSIT AUDIT LIST

app.get(
    "/api/admin/audit/deposits",
    auth,
    admin,
    auditReport(
        Recharge,
        "orderId amount method status createdAt paidAt"
    )
);


// WITHDRAWAL AUDIT LIST

app.get(
    "/api/admin/audit/withdrawals",
    auth,
    admin,
    auditReport(
        Withdrawal,
        "orderId amount method status createdAt processedAt"
    )
);


const PAYMENT_CONFIG = {
    app_id: "PKR3371",
    key: "BfdfG0LvIWGVYWfizgobXi7jPDocUeNo", // .env me daal dena
    trade_type: "PKRPH-QR",
    create_url: "https://www.lg-pay.com/api/order/create",
    notify_url: "https://solars.vkmster.com/api/payment/callback",
    return_url: "https://solars.vkmster.com"
};

function md5_sign(data, key) {
    const query = Object.keys(data)
        .filter(k => k !== "sign" && data[k] !== "" && data[k] !== undefined && data[k] !== null)
        .sort()
        .map(k => `${k}=${data[k]}`)
        .join("&");

    return crypto
        .createHash("md5")
        .update(`${query}&key=${key}`, "utf8")
        .digest("hex")
        .toUpperCase();
}

async function http_post(url, data = {}) {
    const response = await axios.post(url, querystring.stringify(data), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: 120000
    });
    return response.data;
}

// ---------- CREATE ORDER ----------
app.post("/api/payment/create", auth, async (req, res) => {
    try {
        const amount = Number(req.body.amount);
        const method = req.body.method;
        const minAmount = 500 || 1;

        if (!Number.isSafeInteger(amount) || amount < minAmount) {
            return res.status(400).json({
                status: false,
                message: `Amount must be PKR ${minAmount} or above`
            });
        }

        if (!["jazzcash", "easypaisa"].includes(method)) {
            return res.status(400).json({ status: false, message: "Invalid payment method" });
        }

        // purane pending orders cancel
        // await Recharge.updateMany(
        //     { user: req.user._id, status: "pending" },
        //     { $set: { status: "cancelled" } }
        // );

        const orderId = crypto.randomUUID().replace(/-/g, "");

        const params = {
            app_id: PAYMENT_CONFIG.app_id,
            trade_type: PAYMENT_CONFIG.trade_type,
            order_sn: orderId,
            money: amount * 100,
            notify_url: PAYMENT_CONFIG.notify_url,
            return_url: PAYMENT_CONFIG.return_url,
            subject: "Recharge",
            user_id: String(req.user._id),
            ip: req.ip
        };

        const payload = { ...params, sign: md5_sign(params, PAYMENT_CONFIG.key) };

        const lgres = await http_post(PAYMENT_CONFIG.create_url, payload);
        console.log("LG-Pay Response:", lgres);

        if (!lgres || lgres.status != 1 || !lgres.data?.pay_url) {
            return res.status(502).json({
                status: false,
                message: "Payment gateway problem, please try again"
            });
        }

        const recharge = await Recharge.create({
            user: req.user._id,
            orderId,
            amount,
            method,
            status: "pending"
        });

        return res.status(201).json({
            status: true,
            message: "Payment order created",
            orderId,
            url: lgres.data.pay_url,
            recharge
        });

    } catch (error) {
        console.error(error);
        return res.status(500).json({ status: false, message: "Order creation failed" });
    }
});

app.post("/api/payment/callback", async (req, res) => {

    const session = await mongoose.startSession();

    try {

        const { order_sn, status } = req.body;

        console.log(req.body,"call back ke andar body")

        // if (
        //     typeof orderId !== "string" ||
        //     !orderId.startsWith("TEST-") ||
        //     !["success", "failed"].includes(status)
        // ) {
        //     return res.status(400).json({
        //         status: false,
        //         message: "Invalid sandbox callback"
        //     });
        // }

        let result;

        await session.withTransaction(async () => {

            const recharge = await Recharge.findOne({
                orderId: order_sn,
                sandbox: true
            }).session(session);

            if (!recharge) {
                throw new Error("Order not found");
            }

            // Prevent duplicate credit

            if (recharge.status !== "pending") {

                result = {
                    duplicate: true,
                    recharge
                };

                return;
            }

            // Failed payment

            // if (status === "failed") {

            //     recharge.status = "failed";
            //     recharge.paidAt = null;

            //     await recharge.save({ session });

            //     result = { recharge };

            //     return;
            // }

            // Validate sandbox amount

            const amount = Number(recharge.amount);

            // if (
            //     !Number.isSafeInteger(amount) ||
            //     amount < 1 ||
            //     amount > 10000
            // ) {
            //     throw new Error("Invalid recharge amount");
            // }

            // Credit virtual points

            const user = await User.findOneAndUpdate(
                {
                    _id: recharge.user,
                   
                },
                {
                    $inc: {
                        points: amount
                    }
                },
                {
                    new: true,
                    session
                }
            );

            if (!user) {
                throw new Error(
                    "User not found or points limit exceeded"
                );
            }

            // Update recharge status

            recharge.status = "success";
            recharge.paidAt = new Date();

            await recharge.save({ session });

            // Pakistan date

            const day = new Intl.DateTimeFormat("en-CA", {
                timeZone: "Asia/Karachi",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).format(new Date());

            // Save activity history

            await Activity.create([{
                user: recharge.user,
                kind: "sandbox_recharge",
                points: amount,
                day
            }], {
                session
            });

            result = {
                recharge,
                creditedPoints: amount,
                balance: user.points
            };

        });

        return res.json({
            status: true,
            message: result.duplicate
                ? "Order already processed"
                : "Sandbox callback processed",
            ...result
        });

    } catch (error) {

        console.error("Callback Error:", error);

        return res.status(500).json({
            status: false,
            message: error.message
        });

    } finally {

        await session.endSession();

    }

});


app.get("/api/payment/status/:orderId", auth, async (req, res) => {

    try {

        const recharge = await Recharge.findOne({

            orderId: req.params.orderId,
            user: req.user._id,
            sandbox: true

        });

        if (!recharge) {

            return res.status(404).json({
                status: false,
                message: "Order not found"
            });

        }

        return res.json({
            status: true,
            recharge
        });

    } catch (error) {

        return res.status(500).json({
            status: false,
            message: "Unable to fetch status"
        });

    }

});



app.get("/api/payment/history", auth, async (req, res) => {

    try {

        const recharges = await Recharge.find({

            user: req.user._id,
            sandbox: true

        })
        .sort({ createdAt: -1 })
        .limit(100);

        return res.json({
            status: true,
            recharges
        });

    } catch (error) {

        return res.status(500).json({
            status: false,
            message: "Unable to load history"
        });

    }

});

app.post("/api/withdraw", auth, async (req, res) => {

    const session = await mongoose.startSession();

    try {

        const amount = Number(req.body.amount);
        const { method, testAccountId } = req.body;

        const userId = req.user._id || req.user.id;

        if (
            !Number.isSafeInteger(amount) ||
            amount < 10000 ||
            amount > 50000
        ) {
            return res.status(400).json({
                status: false,
                message: "Withdrawal limit is 10,000 - 50,000 points"
            });
        }

        if (!["jazzcash", "easypaisa", "bank"].includes(method)) {
            return res.status(400).json({
                status: false,
                message: "Invalid payment method"
            });
        }

        if (
            typeof testAccountId !== "string" ||
            !/^TEST-[A-Z0-9-]{1,40}$/.test(testAccountId)
        ) {
            return res.status(400).json({
                status: false,
                message: "Valid test account required"
            });
        }

        let withdrawal;

        await session.withTransaction(async () => {

            const user = await User.findOneAndUpdate(
                {
                    _id: userId,
                    points: { $gte: amount }
                },
                {
                    $inc: { points: -amount }
                },
                {
                    new: true,
                    session
                }
            );

            if (!user) {
                throw new Error("Insufficient wallet balance");
            }

            const records = await Withdrawal.create([{

                user: userId,
                orderId: "WD-TEST-" + crypto.randomUUID(),
                amount,
                method,
                testAccountId,
                status: "pending",
                sandbox: true

            }], { session });

            withdrawal = records[0];

        });

        return res.status(201).json({
            status: true,
            message: "Test withdrawal request submitted",
            withdrawal
        });

    } catch (error) {

        return res.status(400).json({
            status: false,
            message: error.message
        });

    } finally {

        await session.endSession();

    }

});


app.get("/api/withdraw/history", auth, async (req, res) => {

    try {

        const withdrawals = await Withdrawal.find({
            user: req.user._id || req.user.id,
            sandbox: true
        })
        .sort({ createdAt: -1 })
        .limit(100);

        return res.json({
            status: true,
            withdrawals
        });

    } catch (error) {

        return res.status(500).json({
            status: false,
            message: "Unable to load withdrawal history"
        });

    }

});


app.get("/api/admin/withdrawals", auth, admin, async (req, res) => {

    try {

        const filter = { sandbox: true };

        if (["pending", "approved", "rejected"].includes(req.query.status)) {

            filter.status = req.query.status;

        }

        const withdrawals = await Withdrawal.find(filter)
            .populate("user", "username points")
            .sort({ createdAt: -1 })
            .limit(200);

        return res.json({
            status: true,
            withdrawals
        });

    } catch (error) {

        return res.status(500).json({
            status: false,
            message: "Unable to load withdrawals"
        });

    }

});


app.put(
    "/api/admin/withdrawals/:id/approve",
    auth,
    admin,
    async (req, res) => {

        try {

            const withdrawal = await Withdrawal.findOneAndUpdate(
                {
                    _id: req.params.id,
                    status: "pending",
                    sandbox: true
                },
                {
                    $set: {
                        status: "approved",
                        processedBy: req.user._id || req.user.id,
                        processedAt: new Date(),
                        adminRemark: "Sandbox approval"
                    }
                },
                { new: true }
            );

            if (!withdrawal) {

                return res.status(409).json({
                    status: false,
                    message: "Request not found or already processed"
                });

            }

            return res.json({
                status: true,
                message: "Test withdrawal approved",
                withdrawal
            });

        } catch (error) {

            return res.status(400).json({
                status: false,
                message: error.message
            });

        }

    }
);

app.put(
    "/api/admin/withdrawals/:id/reject",
    auth,
    admin,
    async (req, res) => {

        const session = await mongoose.startSession();

        try {

            await session.withTransaction(async () => {

                const withdrawal = await Withdrawal.findOneAndUpdate(
                    {
                        _id: req.params.id,
                        status: "pending",
                        sandbox: true
                    },
                    {
                        $set: {
                            status: "rejected",
                            processedBy: req.user._id || req.user.id,
                            processedAt: new Date(),
                            adminRemark: String(
                                req.body.remark || "Rejected by admin"
                            ).slice(0, 500)
                        }
                    },
                    {
                        new: true,
                        session
                    }
                );

                if (!withdrawal) {

                    throw new Error(
                        "Request not found or already processed"
                    );

                }

                const result = await User.updateOne(
                    {
                        _id: withdrawal.user,
                        points: {
                            $lte: 100000000 - withdrawal.amount
                        }
                    },
                    {
                        $inc: {
                            points: withdrawal.amount
                        }
                    },
                    { session }
                );

                if (result.matchedCount !== 1) {

                    throw new Error("Unable to refund balance");

                }

            });

            return res.json({
                status: true,
                message: "Withdrawal rejected and points refunded"
            });

        } catch (error) {

            return res.status(400).json({
                status: false,
                message: error.message
            });

        } finally {

            await session.endSession();

        }

    }
);








// ==================================================
// GLOBAL ERROR HANDLER
// ==================================================

app.use((error, req, res, next) => {

    console.error(error.message);

    const duplicate = error.code === 11000;

    res.status(duplicate ? 409 : 400).json({
        error: duplicate
            ? "Already exists"
            : error.message
    });
});


// ==================================================
// DATABASE CONNECTION AND SERVER START
// ==================================================

async function startServer() {

    try {

        await mongoose.connect(
            process.env.MONGO_URI
        );

        console.log("MongoDB connected successfully");

        console.log(
            "Database:",
            mongoose.connection.name
        );

        await Promise.all([
            User.init(),
            Plan.init(),
            Enrollment.init(),
            Ledger.init(),
            Activity.init(),
            Spin.init()
        ]);

        app.listen(PORT, () => {

            console.log(
                `Server running on port ${PORT}`
            );

            console.log(
                `Website: http://localhost:${PORT}`
            );
        });


        // Daily virtual rewards at midnight
        cron.schedule(
            "0 0 * * *",
            () => {
                rewards().catch(console.error);
            },
            {
                timezone: TIMEZONE
            }
        );

        console.log(
            "Daily reward cron configured:",
            TIMEZONE
        );


        // Process pending virtual rewards on startup
        rewards().catch(console.error);

    } catch (error) {

        console.error(
            "Server startup failed:",
            error.message
        );

        process.exit(1);
    }
}

startServer();
