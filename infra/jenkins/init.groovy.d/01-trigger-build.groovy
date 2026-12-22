import jenkins.model.Jenkins

def jobName = System.getenv("JENKINS_JOB_NAME") ?: "queuedesk-ci"
def job = Jenkins.get().getItem(jobName)
if (job != null && job.isBuildable() && job.getLastBuild() == null) {
  job.scheduleBuild2(0)
  println("QueueDesk Jenkins: Scheduled initial build for job ${jobName}")
}
