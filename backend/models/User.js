const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: [true, 'Please provide a username'],
        unique: true,
        trim: true,
        minlength: 3
    },
    email: {
        type: String,
        required: [true, 'Please provide an email'],
        unique: true,
        lowercase: true,
        trim: true,
        match: [
            /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/,
            'Please provide a valid email'
        ]
    },
    password: {
        type: String,
        required: [
            function () {
                return !this.googleId && !this.githubId;
            },
            'Please provide a password'
        ],
        minlength: 6,
        select: false
    },
    googleId: {
        type: String,
        unique: true,
        sparse: true,
        index: true
    },
    githubId: {
        type: String,
        unique: true,
        sparse: true,
        index: true
    },
    avatarUrl: {
        type: String,
        default: ''
    },
    authProviders: {
        type: [String],
        enum: ['local', 'google', 'github'],
        default: ['local']
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Encrypt password before saving when a local password is set or modified
userSchema.pre('save', async function(next) {
    if (!this.password || !this.isModified('password')) {
        return next();
    }
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function(enteredPassword) {
    if (!this.password) return false;
    return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
