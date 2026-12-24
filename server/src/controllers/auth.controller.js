import { registerStaff, loginUser } from '../services/auth.service.js';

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

export async function login(req, res, next) {
  try {
    const user = await loginUser({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    // Step 6 will add tokens here. For now we only confirm the credentials.
    res.json({ message: 'Credentials accepted', user });
  } catch (err) {
    next(err);
  }
}
