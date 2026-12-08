import jwt from 'jsonwebtoken'
import bcrypt from 'bcrypt'
import { UserModel } from '../models/UserModel.js'
import { recordAuditLog } from './auditLogger.js'

export const loginAuthentication = async (req, res) => {
  try {
    const { email, password } = req.body

    if (!email || !password) {
      return res.status(400).json({ message: ["Email and password are required"] })
    }

    const user = await UserModel.findOne({ email: email.toLowerCase().trim() })
    if (!user || !user.isActive) {
      return res.status(401).json({ message: ["Invalid email or password"] })
    }

    const isPasswordMatch = await bcrypt.compare(password, user.password)
    if (!isPasswordMatch) {
      return res.status(401).json({ message: ["Invalid email or password"] })
    }

    const secretKey = process.env.JWT_SECRET || 'fallback_super_secret_key'
    const token = jwt.sign(
      { id: user._id, email: user.email }, 
      secretKey, 
      { expiresIn: '1d' }
    )

    const isProduction = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true'
    res.cookie('token', token, {
      httpOnly: true,                 
      secure: isProduction, 
      sameSite: isProduction ? 'none' : 'lax', 
      maxAge: 24 * 60 * 60 * 1000     
    })

    const loggedInUser = user.toObject()
    delete loggedInUser.password
    delete loggedInUser.isActive

    await recordAuditLog({
      user: user._id,
      userEmail: user.email,
      action: 'JWT_LOGIN',
      status: 'VERIFIED',
      details: `JWT session issued for ${user.email} (HTTP-only cookie, 24h TTL)`,
      metadata: {
        jwtExpiresIn: '1d',
        ip: req.ip || req.headers['x-forwarded-for'] || 'localhost',
      }
    })
  
    return res.status(200).json({
      message: "Login successful!",
      payload: loggedInUser
    })

  } catch (error) {
    console.error("Login Service Error:", error)
    return res.status(500).json({ message: ["Internal server error during login"] })
  }
}


export const logoutUserSession = async (req, res) => {
  const secretKey = process.env.JWT_SECRET || 'fallback_super_secret_key'
  const token = req.cookies?.token
  if (token) {
    try {
      const decoded = jwt.verify(token, secretKey)
      await recordAuditLog({
        user: decoded.id,
        userEmail: decoded.email || 'user',
        action: 'JWT_LOGOUT',
        status: 'SUCCESS',
        details: `JWT session terminated for ${decoded.email || decoded.id}`,
      })
    } catch {
      // Ignore expired/invalid token during logout
    }
  }

  const isProduction = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true'
  res.clearCookie('token', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax'
  })
  return res.status(200).json({ message: "Logged out successfully!" })
}

export const getAuthenticatedUser = async (req) => {
  const token = req.cookies?.token
  if (!token) return null

  try {
    const secretKey = process.env.JWT_SECRET || 'fallback_super_secret_key'
    const decoded = jwt.verify(token, secretKey)
    if (!decoded.id) return null
    return await UserModel.findOne(
      { _id: decoded.id, isActive: true },
      { email: 1, isActive: 1 }
    ).lean()
  } catch {
    return null
  }
}
