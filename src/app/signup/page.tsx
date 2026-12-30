"use client";

import { AddressDetailsFields } from '@/components/location/AddressDetailsFields';
import type { AddressDetails } from '@/lib/location/address-details';
import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Eye, EyeOff, ArrowRight, Loader2, User, Briefcase } from "lucide-react";
import { AddressAutocomplete } from "@/components/location/AddressAutocomplete";
import { VerifiedLocationFields } from "@/components/location/VerifiedLocationFields";
import { useVerifiedMarketLocation } from "@/hooks/useVerifiedMarketLocation";

function safeRedirect(value: string | null) {
    if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return null;
    return value;
}

function SignupPageContent() {
    const searchParams = useSearchParams();
    const roleParam = searchParams.get("role");
    const redirectTarget = safeRedirect(searchParams.get("redirect"));
    const isBusinessRegistrationSignup = searchParams.get("flow") === "business" || redirectTarget === "/register-business";
    const [showPassword, setShowPassword] = useState(false);
    const [email, setEmail] = useState("");
    const [resume, setResume] = useState(false);
    useEffect(() => {
        void createClient().auth.getUser().then(({data}) => {
            if (data.user?.email && data.user.email_confirmed_at) {
                setEmail(data.user.email);
                setResume(true);
            }
        });
    },[]);
    const [password, setPassword] = useState("");
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    const [phone, setPhone] = useState("");
    const [address, setAddress] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [role, setRole] = useState<"client" | "provider">(
        isBusinessRegistrationSignup ? "client" : roleParam === "client" || roleParam === "provider" ? roleParam : "client"
    );
    const signupRole = isBusinessRegistrationSignup ? "client" : role;
    const marketLocation = useVerifiedMarketLocation();

    async function handleGoogleSignup() {
        setError(null);
        const next = signupRole === "provider" ? "/seller-register" : redirectTarget || "/";
        try {
            const { error } = await createClient().auth.signInWithOAuth({provider:"google",options:{redirectTo:`${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,scopes:"email profile"}});
            if (error) setError("Google sign-in is currently unavailable. Please try email sign-up.");
        } catch { setError("Could not reach Google. Please try again."); }
    }

    async function handleSignup(e: React.FormEvent) {
        e.preventDefault();
        setLoading(true);
        setError(null);

        if (signupRole === "provider") {
            window.location.href = "/seller-register";
            return;
        }
        if (!marketLocation.location || !marketLocation.token) {
            setError("Allow location access and verify your marketplace location before creating an account.");
            setLoading(false);
            return;
        }

        try {
        const response = await fetch("/api/auth/register-buyer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ firstName, lastName, email, useExistingAccount:resume, password:resume ? undefined : password, phone, address, locationToken: marketLocation.token, addressDetails: marketLocation.addressDetails }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            setError(payload.error || "Failed to create account");
            setLoading(false);
            return;
        }
        if (payload.warning) window.alert(payload.warning);
        window.location.href = redirectTarget || (resume ? "/dashboard" : "/login?registered=1");
        } catch {
            setError("Could not confirm account setup. Sign in first, then return here to finish.");
            setLoading(false);
        }
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-red-50 via-white to-blue-50 flex items-center justify-center p-4">
            <div className="w-full max-w-md space-y-6">
                {/* Logo */}
                <div className="text-center">
                    <Image
                        src="/anyjoblogo-removebg-preview.png"
                        alt="AnyJob"
                        width={150}
                        height={55}
                        priority
                        className="mx-auto h-14 w-auto"
                    />
                    <p className="text-gray-600 mt-2">
                        {isBusinessRegistrationSignup
                            ? "Create your account to register a business"
                            : `Create your ${role === 'provider' ? 'provider' : 'client'} account`}
                    </p>
                </div>

                {/* Role Toggle */}
                {isBusinessRegistrationSignup ? (
                    <Card className="border-amber-200 bg-amber-50">
                        <CardContent className="p-4">
                            <div className="flex items-start gap-3 text-amber-950">
                                <Briefcase className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                                <div>
                                    <p className="text-sm font-bold">Business registration account</p>
                                    <p className="mt-1 text-sm leading-6 text-amber-900">
                                        Create a standard account first. After signup, you will continue to the business registration questionnaire for verification.
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                ) : (
                    <Card>
                        <CardContent className="p-4">
                            <div className="flex gap-2">
                                <Button
                                    variant={role === 'client' ? 'default' : 'outline'}
                                    className="flex-1"
                                    onClick={() => setRole('client')}
                                >
                                    <User className="w-4 h-4 mr-2" />
                                    Client
                                </Button>
                                <Button
                                    variant={role === 'provider' ? 'default' : 'outline'}
                                    className="flex-1"
                                    onClick={() => setRole('provider')}
                                >
                                    <Briefcase className="w-4 h-4 mr-2" />
                                    Provider
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Signup Form */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-xl">
                            {isBusinessRegistrationSignup ? "Create account for business registration" : `Join as ${role === 'provider' ? 'Service Provider' : 'Client'}`}
                        </CardTitle>
                        <CardDescription>
                            {isBusinessRegistrationSignup
                                ? "You will be sent to the business registration flow after account creation."
                                : role === 'provider' 
                                ? 'Start offering your services to clients'
                                : 'Book services from trusted providers'
                            }
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {error && (
                            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                                {error}
                            </div>
                        )}

                    <form onSubmit={handleSignup} className="space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <Input
                                        type="text"
                                        placeholder="First name"
                                        value={firstName}
                                        onChange={(e) => setFirstName(e.target.value)}
                                        required
                                        className="h-11"
                                    />
                                </div>
                                <div>
                                    <Input
                                        type="text"
                                        placeholder="Last name"
                                        value={lastName}
                                        onChange={(e) => setLastName(e.target.value)}
                                        required
                                        className="h-11"
                                    />
                                </div>
                            </div>
                            <div>
                                <Input
                                    type="email"
                                    placeholder="Email address"
                                    readOnly={resume}
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                    className="h-11"
                                />
                            </div>
                            <div>
                                <Input
                                    type="tel"
                                    placeholder="Phone number"
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    className="h-11"
                                />
                            </div>
                            <div>
                                <AddressDetailsFields address={address} onAddressChange={setAddress} details={marketLocation.addressDetails} onDetailsChange={marketLocation.setAddressDetails} />
                            </div>
                            <VerifiedLocationFields
                                location={marketLocation.location}
                                loading={marketLocation.loading}
                                error={marketLocation.error}
                                onRetry={() => void marketLocation.requestLocation()}
                            />
                            {!resume && <div className="relative">
                                <Input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                    className="h-11 pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>}
                            <Button type="submit" className="w-full h-11" disabled={loading || (signupRole === "client" && !marketLocation.token)}>
                                {loading ? (
                                    <>
                                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                        Creating account...
                                    </>
                                ) : (
                                    <>
                                        {signupRole === "provider" ? "Continue provider registration" : isBusinessRegistrationSignup ? "Create account and continue" : resume ? "Finish account setup" : "Create Account"}
                                        <ArrowRight className="w-4 h-4 ml-2" />
                                    </>
                                )}
                            </Button>
                        </form>

                        <div className="relative">
                            <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t" />
                            </div>
                            <div className="relative flex justify-center text-xs uppercase">
                                <span className="bg-white px-2 text-gray-500">Or continue with</span>
                            </div>
                        </div>

                        <Button
                            onClick={handleGoogleSignup}
                            variant="outline"
                            className="w-full h-11"
                        >
                            <svg className="w-4 h-4 mr-2" viewBox="0 0 24 24">
                                <path
                                    fill="currentColor"
                                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                                />
                                <path
                                    fill="currentColor"
                                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                                />
                                <path
                                    fill="currentColor"
                                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                                />
                                <path
                                    fill="currentColor"
                                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                                />
                            </svg>
                            Continue with Google
                        </Button>
                    </CardContent>
                </Card>

                {/* Login Link */}
                <div className="text-center text-sm text-gray-600">
                    Already have an account?{" "}
                    <Link href={isBusinessRegistrationSignup ? "/login?redirect=/register-business" : "/login"} className="text-red-600 hover:text-red-700 font-semibold">
                        Sign in
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default function SignupPage() {
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><p>Loading...</p></div>}>
            <SignupPageContent />
        </Suspense>
    );
}
