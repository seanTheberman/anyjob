"use client";

import { useState, useEffect } from "react";
import { ArrowLeft, MapPin, Mail, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface Profile {
  id: string;
  first_name: string;
  last_name: string;
  profile_image_url?: string;
  avatar_url?: string;
  bio?: string;
  city?: string;
  created_at?: string;
  rating?: number;
  review_count?: number;
}

export default function PublicProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const [profileId, setProfileId] = useState<string>("");
  
  useEffect(() => {
    params.then(p => setProfileId(p.id));
  }, [params]);
  
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    setLoading(true);
    setProfile(null);

    const fetchProfile = async () => {
      let redirecting = false;
      try {
        const response = await fetch(`/api/profile/${encodeURIComponent(profileId)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]) });
        if (response.ok) {
          const data = await response.json();
          if (controller.signal.aborted) return;
          if (data.provider?.id) {
            redirecting = true;
            router.replace(`/providers/${encodeURIComponent(data.provider.id)}`);
            return;
          }
          if (!data.error) {
            setProfile(data as Profile);
          }
        }
      } catch (error) {
        console.error("Error fetching profile:", error);
      } finally {
        if (!controller.signal.aborted && !redirecting) setLoading(false);
      }
    };

    fetchProfile();
    return () => controller.abort();
  }, [profileId, router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading profile...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Profile Not Found</h1>
          <p className="text-gray-600 mb-4">This profile could not be found or is not public.</p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto py-8 px-4">
        <button
          type="button"
          onClick={() => window.history.length > 1 ? router.back() : router.push("/")}
          className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          {/* Header */}
          <div className="bg-gradient-to-r from-blue-600 to-blue-700 h-32"></div>
          
          <div className="px-6 pb-6">
            {/* Profile Info */}
            <div className="relative -mt-16 mb-6 flex flex-wrap items-end gap-4">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full border-4 border-white bg-gray-200 flex items-center justify-center sm:h-32 sm:w-32">
                {profile.profile_image_url || profile.avatar_url ? (
                  <img
                    src={profile.profile_image_url || profile.avatar_url}
                    alt={`${profile.first_name} ${profile.last_name}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gray-300 flex items-center justify-center">
                    <span className="text-3xl font-bold text-gray-600">
                      {profile.first_name?.[0]}{profile.last_name?.[0]}
                    </span>
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 pt-16">
                <h1 className="break-words text-xl font-bold text-gray-900 sm:text-2xl">
                  {profile.first_name} {profile.last_name}
                </h1>
                {profile.created_at && <p className="text-gray-600">Member since {new Date(profile.created_at).getFullYear()}</p>}
              </div>
            </div>

            {/* Stats */}
            <div className="mb-8 grid grid-cols-2 gap-4 border-y py-4">
              <div className="text-center p-4 bg-gray-50 rounded-lg">
                <div className="text-2xl font-bold text-gray-900">{Number(profile.review_count) > 0 && Number.isFinite(Number(profile.rating)) ? Number(profile.rating).toFixed(1) : "--"}</div>
                <div className="text-sm text-gray-600 flex items-center justify-center gap-1">
                  <Star className="w-4 h-4 fill-yellow-400 text-yellow-400" />
                  Rating
                </div>
              </div>
              <div className="text-center p-4 bg-gray-50 rounded-lg">
                <div className="text-2xl font-bold text-gray-900">{Number(profile.review_count) || 0}</div>
                <div className="text-sm text-gray-600">Reviews</div>
              </div>
            </div>

            {/* About */}
            <div className="mb-8">
              <h2 className="text-lg font-semibold text-gray-900 mb-3">About</h2>
              <p className="text-gray-600">
                {profile.bio || "No bio provided yet."}
              </p>
            </div>

            {/* Location */}
            {profile.city && (
              <div className="mb-8">
                <h2 className="text-lg font-semibold text-gray-900 mb-3">Location</h2>
                <div className="flex items-center gap-2 text-gray-600">
                  <MapPin className="w-4 h-4" />
                  <span>{profile.city}</span>
                </div>
              </div>
            )}

            {/* Contact */}
            <div className="border-t pt-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-3">Contact</h2>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-gray-600">
                  <Mail className="w-4 h-4" />
                  <span>Email available through chat</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
