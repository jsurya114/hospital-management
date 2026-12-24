import { registerStaff } from '../services/auth.service.js';

export async function register(req, res, next) {
  try {
    await registerStaff(req.body);
    // Same response whether or not the email already existed.
    res.status(202).json({
      message: 'Registration received. A hospital admin must approve your account before you can log in.',
    });
  } catch (err) {
    next(err);
  }
}
