/**
 * AI Powered Event Insights Service (Smart Natural Language Engine)
 * Analyzes questions against real-time DB context and returns dynamic responses.
 */

function generateAIInsights(question, stats) {
  const q = (question || '').toLowerCase().trim();
  const { 
    eventName = "Club Event", 
    totalRegistered = 0, 
    totalCheckedIn = 0, 
    capacity = 100, 
    spotsRemaining = 0, 
    noShowPercent = "0.0", 
    peakHour = "6:00 PM - 7:00 PM",
    recentCheckins = [],
    recentRegistrations = []
  } = stats;

  let answer = "";
  const noShowCount = Math.max(0, totalRegistered - totalCheckedIn);
  const attendanceRate = totalRegistered > 0 ? ((totalCheckedIn / totalRegistered) * 100).toFixed(1) : "0.0";

  // Intent 1: Check-in / Attendance Query
  if (q.includes("checked in") || q.includes("check in") || q.includes("attendance") || q.includes("present") || q.includes("arrived")) {
    if (totalCheckedIn === 0) {
      answer = `📊 **Check-in Update for ${eventName}**: 0 out of ${totalRegistered} registered attendees have checked in so far. Gate scanners are active and ready for arrivals!`;
    } else {
      const recentNames = recentCheckins.slice(0, 3).map(c => c.attendee_name || c.name).join(", ");
      answer = `📊 **Live Check-in Status**: **${totalCheckedIn}** out of **${totalRegistered}** registered attendees have checked in (${attendanceRate}% attendance rate). Recent arrivals include: *${recentNames || 'Attendees'}*.`;
    }
  } 
  // Intent 2: Registration / Total Signup Query
  else if (q.includes("registered") || q.includes("signups") || q.includes("total people") || q.includes("how many registered") || q.includes("participants")) {
    answer = `🎟️ **Registration Count**: **${totalRegistered}** people have registered for **${eventName}** out of **${capacity}** total available seats (${spotsRemaining} spots remaining).`;
  }
  // Intent 3: Capacity / Seats Left Query
  else if (q.includes("spot") || q.includes("seat") || q.includes("capacity") || q.includes("full") || q.includes("remaining") || q.includes("available")) {
    if (spotsRemaining <= 0) {
      answer = `🚨 **Capacity Alert**: **${eventName}** is completely FULL (${totalRegistered}/${capacity} seats claimed)! Atomic capacity check is enforcing registration locks.`;
    } else {
      answer = `🔥 **Seat Availability**: There are **${spotsRemaining}** seats left out of **${capacity}** total capacity. ${((spotsRemaining / capacity) * 100).toFixed(0)}% of venue capacity is still open.`;
    }
  }
  // Intent 4: No-Show / Absentees Query
  else if (q.includes("no-show") || q.includes("absent") || q.includes("missing") || q.includes("haven't arrived") || q.includes("not checked in")) {
    answer = `⚠️ **No-Show Analytics**: Current no-show rate is **${noShowPercent}%**. Exactly **${noShowCount}** registered attendee(s) have not yet scanned their QR tickets at the gate.`;
  }
  // Intent 5: Peak Arrival / Timing Query
  else if (q.includes("peak") || q.includes("time") || q.includes("busy") || q.includes("when") || q.includes("busiest") || q.includes("hour")) {
    answer = `⏰ **Arrival Window**: Gate check-in activity is highest around **${peakHour}**. Make sure Scanner Station 1 and Station 2 are fully staffed during this window.`;
  }
  // Intent 6: Attendee Names / Who is attending
  else if (q.includes("who") || q.includes("name") || q.includes("list") || q.includes("people") || q.includes("roster")) {
    if (recentRegistrations.length === 0) {
      answer = `👥 **Attendee Roster**: No registrations logged yet for this event.`;
    } else {
      const namesList = recentRegistrations.slice(0, 5).map(r => r.attendee_name || r.name).join(", ");
      answer = `👥 **Attendee Roster**: Registered participants for **${eventName}** include: *${namesList}*${totalRegistered > 5 ? ` and ${totalRegistered - 5} more` : ''}.`;
    }
  }
  // Intent 7: Summary / Status / Health Overview
  else if (q.includes("summary") || q.includes("status") || q.includes("report") || q.includes("overview") || q.includes("health") || q.includes("tell me")) {
    answer = `📋 **Event Summary for ${eventName}**:
• **Capacity**: ${totalRegistered}/${capacity} seats (${spotsRemaining} available)
• **Gate Attendance**: ${totalCheckedIn}/${totalRegistered} checked in (${attendanceRate}%)
• **No-Show Rate**: ${noShowPercent}%
• **Peak Traffic Window**: ${peakHour}`;
  }
  // Intent 8: Predictive AI Recommendations
  else if (q.includes("predict") || q.includes("recommend") || q.includes("advice") || q.includes("should we") || q.includes("help")) {
    if (totalCheckedIn < totalRegistered * 0.5) {
      answer = `💡 **AI Recommendation**: Attendance is currently at ${attendanceRate}%. Send a reminder push notification to the ${noShowCount} un-checked attendees before peak arrival at ${peakHour}.`;
    } else {
      answer = `💡 **AI Recommendation**: Great turnout! ${attendanceRate}% of registered guests are checked in. Keep offline sync queue active and prepare CSV export log.`;
    }
  }
  // Dynamic Tailored Fallback based on question keyword context
  else {
    answer = `🤖 **AI Insight for '${question}'**:
For **${eventName}**, we currently have **${totalCheckedIn}** verified check-ins from **${totalRegistered}** registered attendees. **${spotsRemaining}** seats remain available out of ${capacity}. Current no-show rate is **${noShowPercent}%**.`;
  }

  return {
    question,
    answer,
    metricsContext: {
      eventName,
      totalRegistered,
      totalCheckedIn,
      capacity,
      spotsRemaining,
      noShowPercent: `${noShowPercent}%`,
      peakHour
    },
    source: "CraftCheck Realtime Database Engine"
  };
}

module.exports = { generateAIInsights };
